# simplegames
Website for simplegames.click.
Just Simple Games.

Petty Grievances lives in `petty-grievances/` and is served from that folder's index page. It keeps its original Canvas-drawn art and simulation, then uses `lighting.js` to derive screen-space normals from the rendered scene and a low-resolution shadow map from one connected body mask per fighter. Separating those masks from the detailed sprite layer prevents limb and prop fragments; the ground projection is also distance-bounded so it cannot trail to the screen edge. WebGL spotlights shade the scene; one key light per stage casts the ground shadows, while player spotlights strengthen during movement and actions. The separate Three.js 3D renderer experiment can be rebuilt locally from the repository root with:

```sh
npm --prefix petty-grievances install
npm --prefix petty-grievances run build:renderer
```

The build writes `petty-grievances-renderer.js` beside the game page; the game page does not load this 3D experiment.
