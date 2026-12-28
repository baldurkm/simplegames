(function () {
  const vertexShader = `
    attribute vec2 aPosition;
    varying vec2 vUv;
    void main() {
      vUv = aPosition * .5 + .5;
      gl_Position = vec4(aPosition, 0., 1.);
    }
  `;

  const normalShader = `
    precision mediump float;
    varying vec2 vUv;
    uniform sampler2D uScene;
    uniform sampler2D uSprites;
    uniform vec2 uTexel;

    float heightAt(vec2 uv) {
      vec2 p = clamp(uv, uTexel, vec2(1.) - uTexel);
      vec4 sprite = texture2D(uSprites, p);
      float sceneHeight = dot(texture2D(uScene, p).rgb, vec3(.2126, .7152, .0722));
      float spriteHeight = dot(sprite.rgb, vec3(.2126, .7152, .0722)) * .58 + sprite.a * .42;
      return mix(sceneHeight, spriteHeight, smoothstep(.02, .14, sprite.a));
    }

    void main() {
      vec2 offset = uTexel * 2.5;
      float left = heightAt(vUv - vec2(offset.x, 0.));
      float right = heightAt(vUv + vec2(offset.x, 0.));
      float down = heightAt(vUv - vec2(0., offset.y));
      float up = heightAt(vUv + vec2(0., offset.y));
      float sprite = texture2D(uSprites, vUv).a;
      vec2 slope = vec2(left - right, down - up) * 4.2;
      slope *= mix(.72, 2.1, step(.05, sprite));
      vec3 normal = normalize(vec3(slope, 1.));
      gl_FragColor = vec4(normal * .5 + .5, 1.);
    }
  `;

  const shadowShader = `
    precision mediump float;
    varying vec2 vUv;
    uniform sampler2D uCasters;
    uniform vec2 uAspect;
    uniform float uFloorY;
    uniform int uShadowLightCount;
    uniform vec3 uShadowLights[4];
    uniform vec2 uShadowDirections[4];
    uniform float uShadowDirectional[4];

    void main() {
      vec4 shadows = vec4(0.);
      if (1. - vUv.y > uFloorY - .025 && texture2D(uCasters, vUv).a < .08) {
        for (int i = 0; i < 4; i++) {
          if (i < uShadowLightCount) {
            bool directional = uShadowDirectional[i] > .5;
            vec2 delta = uShadowLights[i].xy - vUv;
            float distanceToLight = length(delta * uAspect);
            float rayLength = directional ? .5 : distanceToLight;
            if ((directional || distanceToLight < uShadowLights[i].z) && (directional || distanceToLight > .01)) {
              vec2 stepUv = directional ? -uShadowDirections[i] / uAspect * rayLength / 20. : delta / 20.;
              float blocker = 0.;
              float blockerDistance = 1.;
              for (int rayStep = 1; rayStep < 20; rayStep++) {
                float casterAlpha = texture2D(uCasters, vUv + stepUv * float(rayStep)).a;
                if (casterAlpha > .08) {
                  blocker = max(blocker, casterAlpha);
                  if (blockerDistance > .99) blockerDistance = rayLength * float(rayStep) / 20.;
                }
              }
              float reach = 1. - smoothstep(.075, .12, blockerDistance);
              float shadow = smoothstep(.12, .5, blocker) * reach;
              if (i == 0) shadows.r = shadow;
              else if (i == 1) shadows.g = shadow;
              else if (i == 2) shadows.b = shadow;
              else shadows.a = shadow;
            }
          }
        }
      }
      gl_FragColor = shadows;
    }
  `;

  const lightingShader = `
    precision mediump float;
    varying vec2 vUv;
    uniform sampler2D uScene;
    uniform sampler2D uNormalMap;
    uniform sampler2D uShadowMap;
    uniform vec2 uAspect;
    uniform float uAmbient;
    uniform int uLightCount;
    uniform vec4 uLights[8];
    uniform vec4 uLightColors[8];
    uniform vec4 uLightDirections[8];
    uniform float uLightShadowIndices[8];
    uniform float uLightDirectional[8];

    void main() {
      vec3 source = texture2D(uScene, vUv).rgb;
      vec3 normal = normalize(texture2D(uNormalMap, vUv).rgb * 2. - 1.);
      vec4 shadowMap = texture2D(uShadowMap, vUv);
      vec3 illumination = vec3(uAmbient);

      for (int i = 0; i < 8; i++) {
        if (i < uLightCount) {
          vec2 delta = (uLights[i].xy - vUv) * uAspect;
          float distanceToLight = length(delta);
          float directional = uLightDirectional[i];
          float falloff = directional > .5 ? 1. : pow(max(0., 1. - distanceToLight / uLights[i].z), 2.);
          vec3 lightDirection = directional > .5
            ? normalize(vec3(-uLightDirections[i].xy, .72))
            : normalize(vec3(delta, .72));
          float diffuse = .18 + .82 * max(dot(normal, lightDirection), 0.);
          float cone = 1.;
          if (uLightColors[i].a > .5 && directional < .5) {
            float facing = dot(normalize(-delta), normalize(uLightDirections[i].xy));
            cone = smoothstep(uLightDirections[i].z, uLightDirections[i].w, facing);
          }
          float shadow = 0.;
          if (uLightShadowIndices[i] > -.5) {
            float shadowIndex = uLightShadowIndices[i];
            if (shadowIndex < .5) shadow = shadowMap.r;
            else if (shadowIndex < 1.5) shadow = shadowMap.g;
            else if (shadowIndex < 2.5) shadow = shadowMap.b;
            else shadow = shadowMap.a;
          }
          illumination += uLightColors[i].rgb * uLights[i].w * falloff * diffuse * cone * (1. - shadow * .88);
        }
      }

      vec3 linearColor = pow(max(source, vec3(0.)), vec3(2.2));
      vec3 lit = clamp(linearColor * illumination, 0., 1.);
      gl_FragColor = vec4(pow(lit, vec3(1. / 2.2)), 1.);
    }
  `;

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Petty Grievances lighting shader failed: ${message}`);
    }
    return shader;
  }

  function createProgram(gl, fragmentSource) {
    const program = gl.createProgram();
    gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, vertexShader));
    gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Petty Grievances lighting program failed: ${message}`);
    }
    return program;
  }

  function createTexture(gl) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  class SpriteLighting {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'high-performance' })
        || canvas.getContext('experimental-webgl', { alpha: false, antialias: false });
      if (!this.gl) {
        this.ready = false;
        console.error('WebGL is unavailable; Petty Grievances is using its Canvas fallback.');
        return;
      }
      this.ready = true;
      this.initialize();
      canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        this.ready = false;
      });
      canvas.addEventListener('webglcontextrestored', () => {
        this.initialize();
        this.ready = true;
      });
    }

    initialize() {
      const gl = this.gl;
      this.normalProgram = createProgram(gl, normalShader);
      this.shadowProgram = createProgram(gl, shadowShader);
      this.lightingProgram = createProgram(gl, lightingShader);
      this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      this.sceneTexture = createTexture(gl);
      this.spriteTexture = createTexture(gl);
      this.casterTexture = createTexture(gl);
      this.normalTexture = createTexture(gl);
      this.shadowTexture = createTexture(gl);
      this.framebuffer = gl.createFramebuffer();
      this.shadowFramebuffer = gl.createFramebuffer();
      this.resize(this.canvas.width, this.canvas.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('Petty Grievances could not create its WebGL normal-map buffer.');
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFramebuffer);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('Petty Grievances could not create its WebGL shadow-map buffer.');
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    resize(width, height) {
      if (!this.gl || !width || !height) return;
      const gl = this.gl;
      if (this.canvas.width !== width || this.canvas.height !== height) {
        this.canvas.width = width;
        this.canvas.height = height;
      }
      for (const texture of [this.sceneTexture, this.spriteTexture, this.casterTexture, this.normalTexture]) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      this.shadowWidth = Math.max(1, Math.ceil(width / 4));
      this.shadowHeight = Math.max(1, Math.ceil(height / 4));
      gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.shadowWidth, this.shadowHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.normalTexture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFramebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.shadowTexture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
    }

    upload(texture, source) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }

    bindProgram(program) {
      const gl = this.gl;
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      const position = gl.getAttribLocation(program, 'aPosition');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    }

    bindTexture(program, name, texture, unit) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(gl.getUniformLocation(program, name), unit);
    }

    render(sceneCanvas, spriteCanvas, casterCanvas, lights, ambient) {
      if (!this.ready) return false;
      const gl = this.gl, width = this.canvas.width, height = this.canvas.height;
      this.upload(this.sceneTexture, sceneCanvas);
      this.upload(this.spriteTexture, spriteCanvas);
      this.upload(this.casterTexture, casterCanvas);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
      gl.viewport(0, 0, width, height);
      this.bindProgram(this.normalProgram);
      this.bindTexture(this.normalProgram, 'uScene', this.sceneTexture, 0);
      this.bindTexture(this.normalProgram, 'uSprites', this.spriteTexture, 1);
      gl.uniform2f(gl.getUniformLocation(this.normalProgram, 'uTexel'), 1 / width, 1 / height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      const shadowLights = lights.filter(light => light.castShadow).slice(0, 4);
      const shadowIndices = lights.map(light => shadowLights.indexOf(light));
      const shadowData = new Float32Array(12), shadowDirections = new Float32Array(8), shadowDirectional = new Float32Array(4);
      for (let i = 0; i < shadowLights.length; i++) {
        const light = shadowLights[i], j = i * 3;
        shadowData[j] = light.x;
        shadowData[j + 1] = light.y;
        shadowData[j + 2] = light.radius;
        shadowDirectional[i] = light.directional ? 1 : 0;
        if (light.direction) {
          shadowDirections[i * 2] = light.direction[0];
          shadowDirections[i * 2 + 1] = light.direction[1];
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFramebuffer);
      gl.viewport(0, 0, this.shadowWidth, this.shadowHeight);
      this.bindProgram(this.shadowProgram);
      this.bindTexture(this.shadowProgram, 'uCasters', this.casterTexture, 0);
      gl.uniform2f(gl.getUniformLocation(this.shadowProgram, 'uAspect'), width / Math.min(width, height), height / Math.min(width, height));
      gl.uniform1f(gl.getUniformLocation(this.shadowProgram, 'uFloorY'), lights.floorY == null ? .8 : lights.floorY);
      gl.uniform1i(gl.getUniformLocation(this.shadowProgram, 'uShadowLightCount'), shadowLights.length);
      gl.uniform3fv(gl.getUniformLocation(this.shadowProgram, 'uShadowLights[0]'), shadowData);
      gl.uniform2fv(gl.getUniformLocation(this.shadowProgram, 'uShadowDirections[0]'), shadowDirections);
      gl.uniform1fv(gl.getUniformLocation(this.shadowProgram, 'uShadowDirectional[0]'), shadowDirectional);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      this.bindProgram(this.lightingProgram);
      this.bindTexture(this.lightingProgram, 'uScene', this.sceneTexture, 0);
      this.bindTexture(this.lightingProgram, 'uNormalMap', this.normalTexture, 1);
      this.bindTexture(this.lightingProgram, 'uShadowMap', this.shadowTexture, 2);
      const count = Math.min(lights.length, 8), positions = new Float32Array(32), colors = new Float32Array(32), directions = new Float32Array(32), directional = new Float32Array(8);
      const lightShadowIndices = new Float32Array(8);
      lightShadowIndices.fill(-1);
      for (let i = 0; i < count; i++) {
        const light = lights[i], j = i * 4;
        positions[j] = light.x;
        positions[j + 1] = light.y;
        positions[j + 2] = Math.max(.001, light.radius);
        positions[j + 3] = light.intensity;
        directional[i] = light.directional ? 1 : 0;
        colors[j] = light.color[0];
        colors[j + 1] = light.color[1];
        colors[j + 2] = light.color[2];
        colors[j + 3] = light.direction ? 1 : 0;
        lightShadowIndices[i] = shadowIndices[i];
        if (light.direction) {
          directions[j] = light.direction[0];
          directions[j + 1] = light.direction[1];
          directions[j + 2] = light.outer;
          directions[j + 3] = light.inner;
        }
      }
      const resolution = gl.getUniformLocation(this.lightingProgram, 'uAspect');
      gl.uniform2f(resolution, width / Math.min(width, height), height / Math.min(width, height));
      gl.uniform1f(gl.getUniformLocation(this.lightingProgram, 'uAmbient'), ambient);
      gl.uniform1i(gl.getUniformLocation(this.lightingProgram, 'uLightCount'), count);
      gl.uniform4fv(gl.getUniformLocation(this.lightingProgram, 'uLights[0]'), positions);
      gl.uniform4fv(gl.getUniformLocation(this.lightingProgram, 'uLightColors[0]'), colors);
      gl.uniform4fv(gl.getUniformLocation(this.lightingProgram, 'uLightDirections[0]'), directions);
      gl.uniform1fv(gl.getUniformLocation(this.lightingProgram, 'uLightShadowIndices[0]'), lightShadowIndices);
      gl.uniform1fv(gl.getUniformLocation(this.lightingProgram, 'uLightDirectional[0]'), directional);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return true;
    }
  }

  window.PettySpriteLighting = SpriteLighting;
})();
