"""Local PCM speech recognition. No microphone, downloads, or network access."""
import argparse
import base64
import json
import sys

parser = argparse.ArgumentParser()
parser.add_argument('--packages', required=True)
parser.add_argument('--model', required=True)
args = parser.parse_args()
sys.path.insert(0, args.packages)
from vosk import Model, KaldiRecognizer, SetLogLevel

SetLogLevel(-1)
model = Model(args.model)
print(json.dumps({'type': 'ready'}), flush=True)
for line in sys.stdin:
    request = {}
    try:
        request = json.loads(line)
        pcm = base64.b64decode(request['pcm'], validate=True)
        if not 3840 <= len(pcm) <= 1440000 or len(pcm) % 2:
            raise ValueError('Unsupported PCM size.')
        recognizer = KaldiRecognizer(model, 16000)
        recognizer.SetWords(True)
        parts, words = [], []
        for offset in range(0, len(pcm), 8000):
            if recognizer.AcceptWaveform(pcm[offset:offset + 8000]):
                result = json.loads(recognizer.Result())
                parts.append(result.get('text', ''))
                words.extend(result.get('result', []))
        result = json.loads(recognizer.FinalResult())
        parts.append(result.get('text', ''))
        words.extend(result.get('result', []))
        confidence = sum(float(w.get('conf', 0)) for w in words) / len(words) if words else 0
        text = ' '.join(p for p in parts if p).strip()
        accepted = bool(text) and confidence >= 0.45
        print(json.dumps({'id': request['id'], 'text': text if accepted else '', 'confidence': round(confidence, 3), 'uncertain': bool(text) and not accepted}), flush=True)
    except Exception:
        print(json.dumps({'id': request.get('id'), 'error': 'Offline recognition could not process this audio.'}), flush=True)
