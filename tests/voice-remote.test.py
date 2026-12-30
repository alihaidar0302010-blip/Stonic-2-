"""Offline access and peer-scoping checks for the recovered voice HTTP server."""
import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, '\\\\?\\' + str(ROOT / 'runtime/desktop/resources/voice-runtime/venv/Lib/site-packages'))
sys.path.insert(0, str(ROOT / 'features/voice'))
os.environ['STONIC_VOICE_TOKEN'] = 'fixture-remote-voice-capability'
import server
from fastapi.testclient import TestClient


class VoiceRemoteTests(unittest.TestCase):
    def test_peer_close_requires_engine_capability_and_closes_only_the_chosen_peer(self):
        class Peer:
            closed = False
            async def disconnect(self):
                self.closed = True
        first, second = Peer(), Peer()
        server.handler._pcs_map = {'first': first, 'second': second}
        client = TestClient(server.app)
        self.assertIn(client.post('/api/peer/close', json={'pc_id': 'first'}).status_code, (401, 403))
        response = client.post('/api/peer/close', json={'pc_id': 'first'}, headers={'x-stonic-voice-token': 'fixture-remote-voice-capability'})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(first.closed)
        self.assertFalse(second.closed)
        self.assertIn('second', server.handler._pcs_map)
        server.handler._pcs_map.clear()


if __name__ == '__main__':
    unittest.main()
