"""Rebuild the bundled, offline WordPiece encoder. Requires numpy and requests."""
from pathlib import Path
import hashlib
import struct
import json

import numpy as np
import requests

BASE = Path(__file__).resolve().parent.parent
DEST = BASE / 'core' / 'encoder'
CACHE = BASE / '.test-artifacts' / 'potion'
REVISION = 'bf8b056651a2c21b8d2565580b8569da283cab23'
SHA = {
    'model.safetensors': 'f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2',
    'tokenizer.json': 'e67e803f624fb4d67dea1c730d06e1067e1b14d830e2c2202569e3ef0f70bb50',
}

def get(filename):
    path = CACHE / filename
    if not path.exists():
        url = f'https://huggingface.co/minishlab/potion-base-8M/resolve/{REVISION}/{filename}'
        result = requests.get(url, timeout=90)
        result.raise_for_status()
        payload = result.content
    else:
        payload = path.read_bytes()
    if hashlib.sha256(payload).hexdigest() != SHA[filename]:
        raise ValueError(f'Unexpected file for {filename}')
    return payload

raw = get('model.safetensors')
header_size, = struct.unpack('<Q', raw[:8])
tensor = json.loads(raw[8:8 + header_size])['embeddings']
assert tensor['dtype'] == 'F32' and tensor['shape'] == [29528,256] and tensor['data_offsets'][0] == 0
weights = np.frombuffer(raw, dtype='<f4', offset=8 + header_size).reshape(tensor['shape'])
scale = np.maximum(np.max(abs(weights),axis=1) / 127, 1e-12).astype('<f4')
quant = np.rint(weights / scale[:,None]).clip(-127,127).astype('i1')
vocab = json.loads(get('tokenizer.json'))['model']['vocab']
tokens = sorted(vocab, key=vocab.get)
assert [vocab[w] for w in tokens] == list(range(len(weights)))
DEST.mkdir(exist_ok=True,parents=True)
(DEST / 'vectors.bin').write_bytes(scale.tobytes() + quant.tobytes())
(DEST / 'vocab.json').write_text(json.dumps(tokens,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
print('Encoder packed', quant.shape, 'relative error',float(np.linalg.norm(weights - quant*scale[:,None])/np.linalg.norm(weights)))
