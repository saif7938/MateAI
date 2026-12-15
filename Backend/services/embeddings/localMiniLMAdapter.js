/**
 * LocalMiniLMAdapter – runs sentence-transformers/all-MiniLM-L6-v2 (ONNX, 384-d)
 * on the MateAI server through Transformers.js. Note text never leaves the
 * server. Model files are read from EMBEDDING_MODEL_DIR; remote downloads are
 * disabled so the run is reproducible offline.
 */
const { EmbeddingProvider } = require('./embeddingProvider');

let pipelinePromise = null;

const loadPipeline = async (modelDir, modelName) => {
  if (!pipelinePromise) {
    pipelinePromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = modelDir;
      return pipeline('feature-extraction', modelName, { dtype: 'fp32' });
    })().catch((err) => {
      pipelinePromise = null; // allow a later retry
      throw err;
    });
  }
  return pipelinePromise;
};

class LocalMiniLMAdapter extends EmbeddingProvider {
  constructor({ modelDir, modelName = 'all-MiniLM-L6-v2', batchSize = 32 }) {
    super({ modelVersion: `${modelName}:384`, dimensions: 384, host: 'local' });
    this.modelDir = modelDir;
    this.modelName = modelName;
    this.batchSize = batchSize;
  }

  async embed(texts, { signal } = {}) {
    const extractor = await loadPipeline(this.modelDir, this.modelName);
    const vectors = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      const batch = texts.slice(i, i + this.batchSize);
      const output = await extractor(batch, { pooling: 'mean', normalize: true });
      const data = output.data;
      for (let row = 0; row < batch.length; row += 1) {
        vectors.push(Array.from(data.subarray(row * 384, (row + 1) * 384)));
      }
    }
    return { vectors, modelVersion: this.modelVersion, dimensions: 384 };
  }
}

module.exports = { LocalMiniLMAdapter };
