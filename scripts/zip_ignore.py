
import os
import zipfile
import pathspec

folder = "."
output = "project.zip"

# Load .gitignore if it exists
gitignore = os.path.join(folder, ".gitignore")

if os.path.exists(gitignore):
    with open(gitignore, "r", encoding="utf-8") as f:
        spec = pathspec.PathSpec.from_lines("gitwildmatch", f)
else:
    spec = pathspec.PathSpec.from_lines("gitwildmatch", [])

output = os.path.abspath(output)

with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as zipf:
    for root, dirs, files in os.walk(folder):

        # Relative directory path
        relroot = os.path.relpath(root, folder)

        # Exclude ignored directories
        dirs[:] = [
            d for d in dirs
            if not spec.match_file(
                os.path.join(relroot, d).replace("\\", "/") + "/"
            )
        ]

        for file in files:
            filepath = os.path.join(root, file)
            relpath = os.path.relpath(filepath, folder)

            # Exclude output ZIP
            if os.path.abspath(filepath) == output:
                continue

            # Exclude ignored files
            if spec.match_file(relpath.replace("\\", "/")):
                continue

            zipf.write(filepath, relpath)

print(f"Created {output}")
