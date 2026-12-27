import { build } from 'esbuild';

await build({
  entryPoints: ['renderer.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  outfile: 'petty-grievances-renderer.js',
  loader: { '.glsl': 'text' },
  legalComments: 'none'
});
