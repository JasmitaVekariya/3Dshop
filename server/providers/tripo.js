import fs from 'node:fs/promises';
import path from 'node:path';

const TRIPO_BASE = 'https://api.tripo3d.ai/v2/openapi';

async function uploadImageToTripo(filePath, apiKey) {
  const buffer = await fs.readFile(filePath);
  const ext = path.extname(filePath).toLowerCase() === '.png' ? 'png' : 'jpeg';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: `image/${ext}` }), path.basename(filePath));

  const res = await fetch(`${TRIPO_BASE}/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 503 || text.includes('__CF$cv$params')) {
      throw new Error(
        'Tripo3D API is currently blocked by a Cloudflare 503 challenge. Please switch the engine dropdown to "Auto" or "Fal.ai TRELLIS".'
      );
    }
    throw new Error(`Tripo upload failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  return data.data?.image_token;
}

export async function reconstructWithTripo({ files, jobId, modelsDir, onProgress }) {
  const apiKey = process.env.TRIPO_API_KEY;
  if (!apiKey) throw new Error('TRIPO_API_KEY is not configured');

  onProgress(15, 'Uploading shop photos to Tripo3D...');
  const tokens = [];
  for (const file of files.slice(0, 4)) {
    const token = await uploadImageToTripo(file.path, apiKey);
    if (!token) throw new Error('Tripo upload did not return an image_token');
    tokens.push({ type: path.extname(file.path).toLowerCase() === '.png' ? 'png' : 'jpg', file_token: token });
  }

  onProgress(35, 'Starting multi-view 3D reconstruction...');
  const taskRes = await fetch(`${TRIPO_BASE}/task`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      type: 'multiview_to_model',
      files: tokens,
    }),
  });

  if (!taskRes.ok) {
    const text = await taskRes.text();
    throw new Error(`Tripo task creation failed (${taskRes.status}): ${text}`);
  }

  const taskData = await taskRes.json();
  const taskId = taskData.data?.task_id;
  if (!taskId) throw new Error('Tripo did not return a task_id');

  for (let attempt = 0; attempt < 90; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const pollRes = await fetch(`${TRIPO_BASE}/task/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!pollRes.ok) continue;

    const pollData = await pollRes.json();
    const task = pollData.data;
    if (!task) continue;

    const pct = Math.min(90, 40 + Math.round((task.progress || 0) * 0.5));
    onProgress(pct, `Tripo3D generating mesh & textures (${task.progress || 0}%)...`);

    if (task.status === 'success') {
      const glbUrl = task.output?.pbr_model || task.output?.model;
      if (!glbUrl) throw new Error('Tripo task succeeded without a model URL');

      onProgress(95, 'Downloading generated .glb model...');
      const modelRes = await fetch(glbUrl);
      if (!modelRes.ok) throw new Error('Failed to download Tripo .glb model');

      const outName = `${jobId}.glb`;
      const outPath = path.join(modelsDir, outName);
      await fs.writeFile(outPath, Buffer.from(await modelRes.arrayBuffer()));
      return { mode: 'glb', modelUrl: `/api/models/${outName}` };
    }

    if (task.status === 'failed' || task.status === 'cancelled' || task.status === 'unknown') {
      throw new Error(`Tripo task ended with status: ${task.status}`);
    }
  }

  throw new Error('Tripo3D reconstruction timed out');
}
