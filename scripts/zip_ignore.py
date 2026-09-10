import os
import zipfile

import pathspec

folder = "."
output = "project.zip"

# Load .gitignore
with open(os.path.join(folder, ".gitignore"), "r") as f:
    spec = pathspec.PathSpec.from_lines("gitwildmatch", f)

with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as zipf:
    for root, dirs, files in os.walk(folder):
        for file in files:
            filepath = os.path.join(root, file)

            # Relative path for matching .gitignore rules
            relpath = os.path.relpath(filepath, folder)

            # Skip ignored files
            if spec.match_file(relpath):
                continue

            zipf.write(filepath, relpath)

print(f"Created {output}")
