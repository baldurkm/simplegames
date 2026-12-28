// ---------- BOOT ----------
new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#191c26',
  // RESIZE: the canvas tracks the size of its parent (#game), which is driven
  // by CSS. This lets the board fill a phone screen and reflow on rotate while
  // the world itself stays pannable/zoomable. VIEW_W/VIEW_H are the initial
  // (desktop) dimensions until the ScaleManager reads the real parent size.
  scale: { mode: Phaser.Scale.RESIZE, width: VIEW_W, height: VIEW_H },
  scene: TD,
});
