import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { membersApi, projectsApi } from '../api/endpoints';
import { queryKeys } from '../api/queryKeys';
import { useAuth } from '../auth/AuthContext';
import type { MembershipRead, ProjectRead, UserRole } from '../types/api';

export function isProjectArchived(project: ProjectRead | null | undefined): boolean {
  return Boolean(project?.archived_at);
}

export function useProjectsList() {
  return useQuery({
    queryKey: queryKeys.projects.all,
    queryFn: () => projectsApi.list(),
  });
}

export function useProjectWorkspace(projectId: number | null) {
  const { session, enrichIdentity } = useAuth();
  const validId = projectId !== null && Number.isInteger(projectId) && projectId > 0;

  const projectQuery = useQuery({
    queryKey: queryKeys.projects.detail(projectId ?? 0),
    queryFn: () => projectsApi.get(projectId!),
    enabled: validId,
  });

  const membersQuery = useQuery({
    queryKey: queryKeys.members.list(projectId ?? 0),
    queryFn: () => membersApi.list(projectId!),
    enabled: validId,
  });

  const currentMembership = useMemo<MembershipRead | null>(() => {
    if (!membersQuery.data || !session) return null;
    if (session.userId !== undefined) {
      const byId = membersQuery.data.find((m) => m.user_id === session.userId);
      if (byId) return byId;
    }
    const emailLower = session.email.toLowerCase();
    return membersQuery.data.find((m) => m.email.toLowerCase() === emailLower) ?? null;
  }, [membersQuery.data, session]);

  useEffect(() => {
    if (currentMembership) {
      enrichIdentity({
        userId: currentMembership.user_id,
        name: currentMembership.name,
        email: currentMembership.email,
      });
    }
  }, [currentMembership, enrichIdentity]);

  const memberMap = useMemo(() => {
    const map = new Map<number, MembershipRead>();
    for (const member of membersQuery.data ?? []) {
      map.set(member.user_id, member);
    }
    return map;
  }, [membersQuery.data]);

  const project = projectQuery.data ?? null;
  const isArchived = isProjectArchived(project);
  const role: UserRole | null = currentMembership?.role ?? null;
  const isManager = role === 'manager';
  const canManage = Boolean(project && currentMembership && !isArchived);

  return {
    projectQuery,
    membersQuery,
    project,
    members: membersQuery.data ?? [],
    memberMap,
    currentMembership,
    role,
    isManager,
    canManage,
    isArchived,
  };
}
