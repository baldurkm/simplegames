uniform sampler2D tDiffuse;
uniform vec2 uResolution;
uniform float uTime;
uniform float uImpact;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 uv = vUv;
  float offset = (0.0002 + uImpact * 0.0018) * (0.5 + 0.5 * sin(uTime * 3.0));
  vec3 color;
  color.r = texture2D(tDiffuse, uv + vec2(offset, 0.0)).r;
  color.g = texture2D(tDiffuse, uv).g;
  color.b = texture2D(tDiffuse, uv - vec2(offset, 0.0)).b;
  vec2 px = 1.0 / uResolution;
  float center = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float edge = abs(center - dot(texture2D(tDiffuse, uv + vec2(px.x, 0.0)).rgb, vec3(0.2126, 0.7152, 0.0722)))
    + abs(center - dot(texture2D(tDiffuse, uv + vec2(0.0, px.y)).rgb, vec3(0.2126, 0.7152, 0.0722)));
  float ink = smoothstep(0.12, 0.42, edge) * 0.24;
  float scan = 0.99 + 0.01 * sin(uv.y * uResolution.y * 1.5708);
  float grain = (hash(floor(uv * uResolution) + floor(uTime * 24.0)) - 0.5) * 0.009;
  float vignette = smoothstep(1.18, 0.32, length((uv - 0.5) * vec2(1.0, 0.8)));
  color = color * (1.04 - ink) * scan * (0.84 + 0.16 * vignette) + grain;
  gl_FragColor = vec4(color, 1.0);
}
