import { reconstructWithTripo } from './tripo.js';
import { reconstructWithMeshy } from './meshy.js';
import { reconstructWithFal } from './fal.js';
import { reconstructDemo } from './demo.js';

export function getConfiguredProviders() {
  return {
    tripo: Boolean(process.env.TRIPO_API_KEY),
    meshy: Boolean(process.env.MESHY_API_KEY),
    fal: Boolean(process.env.FAL_KEY),
    demo: true,
  };
}

export function resolveProvider(requested = 'auto') {
  const available = getConfiguredProviders();
  if (requested !== 'auto') {
    if (requested === 'demo' || available[requested]) return requested;
    throw new Error(`Provider "${requested}" is not configured. Add its API key to .env or use Demo Mode.`);
  }
  if (available.fal) return 'fal';
  if (available.meshy) return 'meshy';
  if (available.tripo) return 'tripo';
  return 'demo';
}

export async function runReconstruction(provider, context) {
  switch (provider) {
    case 'tripo':
      return reconstructWithTripo(context);
    case 'meshy':
      return reconstructWithMeshy(context);
    case 'fal':
      return reconstructWithFal(context);
    case 'demo':
    default:
      return reconstructDemo(context);
  }
}
