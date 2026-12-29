import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { getConfiguredProviders, resolveProvider, runReconstruction } from './providers/index.js';
import { generateShopkeeperReply, getChatProviderStatus } from './providers/shopkeeperChat.js';
import { analyzeShopPhoto } from './providers/shopAnalyzer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const MODELS_DIR = path.join(DATA_DIR, 'models');
const SAMPLE_IMAGES_DIR = path.join(ROOT_DIR, 'image');

await fs.mkdir(UPLOADS_DIR, { recursive: true });
await fs.mkdir(MODELS_DIR, { recursive: true });

const app = express();
app.use(cors());
app.use(express.json());

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024, files: 6 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  },
});

const jobs = new Map();

app.use('/api/uploads', express.static(UPLOADS_DIR));
app.use('/api/models', express.static(MODELS_DIR));
app.use('/api/samples', express.static(SAMPLE_IMAGES_DIR));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    providers: getConfiguredProviders(),
    chatProviders: getChatProviderStatus(),
  });
});

app.post('/api/analyze-shop', upload.single('photo'), async (req, res) => {
  try {
    let targetPath = req.file?.path;
    if (!targetPath && req.body?.sampleName) {
      targetPath = path.join(SAMPLE_IMAGES_DIR, path.basename(req.body.sampleName));
    }
    if (!targetPath) {
      return res.status(400).json({ error: 'Provide an uploaded photo or sampleName.' });
    }
    const analysis = await analyzeShopPhoto(targetPath);
    res.json(analysis);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Shop analysis failed' });
  }
});

app.post('/api/robot-chat', async (req, res) => {
  try {
    const { messages = [], shopName = 'Corner Kirana Store' } = req.body || {};
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'messages array is required' });
    }
    const result = await generateShopkeeperReply({ messages, shopName });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Shopkeeper chat failed' });
  }
});

app.get('/api/sample-photos', async (_req, res) => {
  try {
    const entries = await fs.readdir(SAMPLE_IMAGES_DIR);
    const images = entries
      .filter((name) => /\.(jpe?g|png|webp)$/i.test(name))
      .map((name) => ({
        name,
        url: `/api/samples/${encodeURIComponent(name)}`,
      }));
    res.json({ images });
  } catch {
    res.json({ images: [] });
  }
});

app.post('/api/reconstruct', upload.array('photos', 6), async (req, res) => {
  try {
    const requestedProvider = req.body.provider || 'auto';
    const shopName = req.body.shopName || 'Shop Interior';
    const sampleNames = req.body.sampleNames ? JSON.parse(req.body.sampleNames) : [];

    let files = (req.files || []).map((f) => ({
      path: f.path,
      originalname: f.originalname,
      publicUrl: `/api/uploads/${encodeURIComponent(f.filename)}`,
    }));

    if (files.length === 0 && Array.isArray(sampleNames) && sampleNames.length > 0) {
      files = sampleNames.map((name) => ({
        path: path.join(SAMPLE_IMAGES_DIR, path.basename(name)),
        originalname: path.basename(name),
        publicUrl: `/api/samples/${encodeURIComponent(path.basename(name))}`,
      }));
    }

    if (files.length < 2) {
      return res.status(400).json({
        error: 'Please upload at least 2 photos of your shop interior from different angles.',
      });
    }

    const provider = resolveProvider(requestedProvider);
    const jobId = crypto.randomUUID().slice(0, 12);

    const job = {
      id: jobId,
      shopName,
      provider,
      status: 'processing',
      progress: 5,
      message: 'Initializing 3D reconstruction...',
      photoCount: files.length,
      createdAt: new Date().toISOString(),
      result: null,
      error: null,
    };
    jobs.set(jobId, job);

    // Run reconstruction in background
    (async () => {
      try {
        const result = await runReconstruction(provider, {
          files,
          jobId,
          shopName,
          modelsDir: MODELS_DIR,
          onProgress: (progress, message) => {
            job.progress = progress;
            job.message = message;
          },
        });
        job.status = 'completed';
        job.progress = 100;
        job.message = '3D model ready';
        job.result = result;
      } catch (err) {
        job.status = 'failed';
        job.error = err.message || 'Reconstruction failed';
        job.message = job.error;
      }
    })();

    res.status(202).json({
      jobId,
      provider,
      status: job.status,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

const distDir = path.join(ROOT_DIR, 'dist');
app.use(
  express.static(distDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) {
        res.setHeader('Cache-Control', 'no-store');
      }
    },
  })
);
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next();
  });
});

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => {
  console.log(`Forma API server running at http://localhost:${PORT}`);
});
