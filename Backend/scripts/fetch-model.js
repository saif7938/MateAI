/**
 * Downloads the all-MiniLM-L6-v2 ONNX weights (Apache-2.0) into ai-models/ and
 * verifies their SHA-256. Source: npm package @maycombhq/embed-model@2.0.0-beta.1,
 * a re-package of Xenova/all-MiniLM-L6-v2 (Hugging Face revision 751bff3).
 * Only the weight file is used; no code from that package is executed.
 */
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const EXPECTED = '759c3cd2b7fe7e93933ad23c4c9181b7396442a2ed746ec7c1d46192c469c46e'; // pragma: allowlist secret (fake test value / public checksum)
const target = path.join(__dirname, '..', 'ai-models', 'all-MiniLM-L6-v2', 'onnx', 'model.onnx');

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

if (fs.existsSync(target) && sha(target) === EXPECTED) {
  console.log('model.onnx already present and verified');
  process.exit(0);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'minilm-'));
execSync('npm pack @maycombhq/embed-model@2.0.0-beta.1 --ignore-scripts', { cwd: tmp, stdio: 'inherit' });
execSync('tar xzf maycombhq-embed-model-2.0.0-beta.1.tgz', { cwd: tmp });
const downloaded = path.join(tmp, 'package', 'model.onnx');
if (sha(downloaded) !== EXPECTED) {
  console.error('SHA-256 mismatch – refusing to install the model');
  process.exit(1);
}
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.copyFileSync(downloaded, target);
console.log('model.onnx installed and verified:', EXPECTED);
