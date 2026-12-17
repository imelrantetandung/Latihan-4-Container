import base64
import subprocess
import unittest

from package import render


IMAGE = "docker.io/demo/rakbaca@sha256:" + "a" * 64
REVISION = "b" * 40


class TestDeployment(unittest.TestCase):
    def test_payload(self):
        template, script = render(IMAGE, REVISION)
        data = template.split("UserData: ")[1].splitlines()[0]
        self.assertEqual(base64.b64decode(data, validate=True).decode(), script)
        self.assertLessEqual(len(script.encode()), 16384)
        self.assertTrue(script.startswith("#!/bin/bash\n"))
        self.assertNotIn("\r", script)
        self.assertNotIn("__MANIFESTS__", script)
        self.assertNotIn("__APP_IMAGE__", script)
        self.assertNotIn("__REVISION__", script)
        self.assertIn(IMAGE, script)
        self.assertIn(REVISION, script)
        subprocess.run(["bash", "-n"], input=script.encode(), check=True)

    def test_nodeports(self):
        _, script = render(IMAGE, REVISION)
        for port, node_port in [(80, 30080), (443, 30443)]:
            self.assertIn(f"--ports=0.0.0.0:{port}:{node_port}", script)
            self.assertIn(f"nodePort: {node_port}", script)

    def test_invalid_input(self):
        for image, revision in [(IMAGE + "\necho", REVISION), ("demo/rakbaca:latest", REVISION),
                                (IMAGE, "main")]:
            with self.assertRaises(ValueError):
                render(image, revision)
