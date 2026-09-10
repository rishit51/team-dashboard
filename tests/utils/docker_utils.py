import os
import time

import docker


def is_container_ready(container):
    container.reload()
    return container.status == "running"


def wait_for_stable_status(container, stable_duration=3, interval=1):
    start_time = time.time()
    stable_count = 0

    while time.time() - start_time < stable_duration:
        if is_container_ready(container):
            stable_count += 1
        else:
            stable_count = 0

        if stable_count >= stable_duration / interval:
            return True

        time.sleep(interval)

    return False


def start_database_container():
    client = docker.from_env()
    scripts_dir = os.path.abspath("./scripts/db-scripts/")
    container_name = "dev_test"

    try:
        existing_cont = client.containers.get(container_name)
        if existing_cont:
            print("Container " + container_name + " exists. Removing....")
            existing_cont.stop()
            existing_cont.remove()

    except docker.errors.NotFound:  # type: ignore
        pass

    finally:
        container_config = {
            "name": container_name,
            "image": "postgres:16.1-alpine3.19",
            "detach": True,
            "ports": {"5432": "8051"},
            "environment": {
                "POSTGRES_USER": "postgres",
                "POSTGRES_PASSWORD": "postgres",
            },
            "volumes": [f"{scripts_dir}:/docker-entrypoint-initdb.d"],
            "network_mode": "tdd_fastapi_default",
        }

        container = client.containers.create(**container_config)
        container.start()

    while not is_container_ready(container):
        time.sleep(1)

    if not wait_for_stable_status(container):
        raise RuntimeError("Container did not stabilize")

    return container
