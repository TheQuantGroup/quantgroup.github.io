import * as THREE from 'three';

'use strict';

  const ASSEMBLY_DELAY_SECONDS = .8;
  const ASSEMBLY_DURATION_SECONDS = 16;
  const RADIUS = 2.7;
  const TWIST = .6;
  const X_MIN = -13.5;
  const X_MAX = 12.5;
  const RUNG_STEP = .38;

  const clamp01 = value => Math.min(1, Math.max(0, value));
  const lerp = (a, b, t) => a + (b - a) * t;

  function smooth(a, b, value) {
    const t = clamp01((value - a) / (b - a));
    return t * t * (3 - 2 * t);
  }

  function ease(t) {
    const x = clamp01(t);
    return x < .5
      ? 4 * x * x * x
      : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function mulberry32(seed) {
    return function random() {
      let t = seed += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function createDnaTransition(root, options = {}) {
    if (!root) return null;

    // The viewport determines layout; the canvas backing buffers never do.
    const viewport = root.querySelector('[data-dna-viewport]');
    const glCanvas = root.querySelector('[data-dna-webgl]');
    const displayCanvas = root.querySelector('[data-dna-canvas]');
    const overlay = displayCanvas?.getContext('2d');
    if (!viewport || !glCanvas || !displayCanvas || !overlay) return null;

    const reducedMotion = Boolean(options.reducedMotion);

    let initialisePromise = null;

    let renderer = null;
    let scene = null;
    let camera = null;
    let helix = null;
    let mesh = null;
    let geometry = null;
    let material = null;
    let colourArray = null;
    let dummy = null;
    let matrix = null;
    let vector = null;

    let particles = [];
    let trackedNodes = [];
    let trackedLinks = [];
    let markedParticleIndices = [];

    let active = false;
    let activation = 0;
    let animationFrame = 0;
    let animationStartTime = null;
    let width = 0;
    let height = 0;
    let pixelWidth = 0;
    let pixelHeight = 0;
    let pixelRatio = 0;
    let lastTime = 0;
    let lastProgress = 0;

    function preload() {
      return Promise.resolve(THREE);
    }

    function buildScene() {
      particles = [];
      const random = mulberry32(0x51474d31);
      const rnd = (a, b) => a + random() * (b - a);

      const gauss = () => {
        let total = 0;
        for (let i = 0; i < 4; i += 1) total += random();
        return (total - 2) / 2;
      };

      function addParticle(x, angle, radius, size, kind) {
        particles.push({
          x,
          angle,
          radius,
          size,
          kind,
          xJitter: rnd(-1.3, 1.3),
          scatterX: gauss(),
          scatterY: gauss(),
          scatterZ: gauss(),
          phase: rnd(0, Math.PI * 2),
          speed: rnd(.3, 1.2)
        });
      }

      for (let x = X_MIN; x <= X_MAX; x += .115) {
        for (let strand = 0; strand < 2; strand += 1) {
          for (let widthIndex = -1; widthIndex <= 1; widthIndex += 1) {
            if (random() < .15) continue;

            addParticle(
              x + rnd(-.03, .03),
              strand * Math.PI + widthIndex * .075,
              RADIUS + rnd(-.08, .08),
              rnd(.09, .16),
              'strand'
            );
          }
        }
      }

      for (let x = X_MIN; x <= X_MAX; x += RUNG_STEP) {
        for (let i = 1; i < 11; i += 1) {
          addParticle(
            x + rnd(-.02, .02),
            0,
            (1 - 2 * i / 11) * RADIUS,
            rnd(.06, .1),
            'rung'
          );
        }
      }

      for (let i = 0; i < 3400; i += 1) {
        const left = random() < .93;
        const x = left
          ? Math.min(X_MIN + Math.pow(random(), .75) * (-X_MIN - .2), -.3)
          : rnd(9, X_MAX + 1);

        addParticle(
          x,
          rnd(0, Math.PI * 2),
          RADIUS * Math.sqrt(random()) * rnd(.5, 1.35),
          rnd(.04, .13),
          'cloud'
        );

        const particle = particles[particles.length - 1];

        if (random() < .55) {
          particle.targetKind = 'strand';
          particle.targetAngle = (random() < .5 ? 0 : Math.PI) + rnd(-.13, .13);
          particle.targetRadius = RADIUS + rnd(-.14, .14);
          particle.targetX = particle.x;
        } else {
          particle.targetKind = 'rung';
          particle.targetX = X_MIN
            + Math.round((particle.x - X_MIN) / RUNG_STEP) * RUNG_STEP
            + rnd(-.03, .03);
          particle.targetRadius = rnd(-.92, .92) * RADIUS;
        }

        particle.cloudScatter =
          (1 - smooth(-10, -.8, particle.x)) * 1.7
          + smooth(8.6, 12.5, particle.x) * 1.4
          + .3;
      }

      geometry = new THREE.BoxGeometry(1, 1, 1);
      material = new THREE.MeshStandardMaterial({
        roughness: .45,
        metalness: .12
      });

      material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance += vColor.rgb * 0.50;\n#endif'
        );
      };

      mesh = new THREE.InstancedMesh(geometry, material, particles.length);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, new THREE.Color());
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      helix.add(mesh);

      const palette = {
        blueDark: new THREE.Color('#345db6'),
        blue: new THREE.Color('#5486e8'),
        blueLight: new THREE.Color('#8fb9ff'),
        blueWhite: new THREE.Color('#d3e3ff'),
        goldDark: new THREE.Color('#b98539'),
        gold: new THREE.Color('#e8b75b'),
        goldLight: new THREE.Color('#ffe3a3'),
        violet: new THREE.Color('#867fcd')
      };

      const startColours = new Float32Array(particles.length * 3);
      const targetColours = new Float32Array(particles.length * 3);

      particles.forEach((particle, index) => {
        const sample = random();

        const blue = (
          sample < .05 ? palette.blueWhite
            : sample < .45 ? palette.blueLight
              : sample < .8 ? palette.blue
                : palette.blueDark
        ).clone();

        const gold = (
          sample < .2 ? palette.goldLight
            : sample < .78 ? palette.gold
              : palette.goldDark
        ).clone();

        if (particle.kind === 'cloud') {
          blue.multiplyScalar(rnd(.65, 1));
          gold.multiplyScalar(rnd(.82, 1));
        }

        blue.toArray(startColours, index * 3);
        gold.toArray(targetColours, index * 3);
      });

      colourArray = mesh.instanceColor.array;

      trackedNodes = [
        [1.4, 0, '778.5 n'],
        [-1.0, 0, '83.1 n'],
        [2.2, 1, '147.1 n'],
        [4.9, 0, '1188.0 n'],
        [6.9, 1, '3348.1 n'],
        [8.6, 0, '742.9 n'],
        [3.0, 1, '2147.1 n'],
        [-2.8, 1, '421.6 n'],
        [-4.6, 0, '612.4 n'],
        [-6.7, 1, '128.9 n'],
        [-8.8, 0, '991.2 n'],
        [-10.9, 1, '364.7 n']
      ].map(([x, strand, label], index) => ({
        x,
        strand,
        label,
        bracket: index % 2 === 0,
        screen: { x: 0, y: 0, z: 0 },
        visibility: 0
      }));

      // Bind each annotation to the nearest actual backbone particle on its strand.
      trackedNodes.forEach(node => {
        let bestDistance = Infinity;
        particles.forEach((particle, index) => {
          if (particle.kind !== 'strand') return;
          const angularError = particle.angle - node.strand * Math.PI;
          if (Math.abs(angularError) > .3) return;
          const distance = Math.abs(particle.x - node.x) + Math.abs(angularError);
          if (distance < bestDistance) {
            bestDistance = distance;
            node.particleIndex = index;
          }
        });
      });

      trackedLinks = [
        [0, 1],
        [0, 2],
        [0, 3],
        [0, 4],
        [0, 5],
        [1, 3],
        [1, 4],
        [2, 5],
        [1, 6],
        [1, 7],
        [7, 8],
        [8, 9],
        [9, 10],
        [10, 11]
      ];

      markedParticleIndices = [];

      for (let i = 0; i < 14; i += 1) {
        let index;

        do {
          index = Math.floor(random() * particles.length);
        } while (
          particles[index].kind !== 'cloud'
          || particles[index].x > -1.5
          || markedParticleIndices.includes(index)
        );

        markedParticleIndices.push(index);
      }

      dummy = new THREE.Object3D();
      matrix = new THREE.Matrix4();
      vector = new THREE.Vector3();

      return {
        palette,
        startColours,
        targetColours
      };
    }

    let colourState = null;

    async function initialise() {
      if (renderer) return renderer;
      if (initialisePromise) return initialisePromise;

      initialisePromise = preload().then(loaded => {
        if (!loaded) return null;

        renderer = new THREE.WebGLRenderer({
          canvas: glCanvas,
          antialias: true,
          alpha: true
        });

        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.12;
        renderer.setClearColor(0x000000, 0);

        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(35, 1, .1, 200);

        scene.add(new THREE.AmbientLight(0xffffff, 1.05));

        const keyLight = new THREE.DirectionalLight(0xfff2d6, 2.2);
        keyLight.position.set(4, 8, 10);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x7894ff, 1.2);
        rimLight.position.set(-10, -4, -6);
        scene.add(rimLight);

        helix = new THREE.Group();
        helix.rotation.z = -.06;
        helix.position.y = .35;
        scene.add(helix);

        colourState = buildScene();

        // Keep the direct, transparent render path from v3. No bloom or
        // CSS blend modes are required for compositing.
        return renderer;
      }).catch(error => {
        console.error('DNA renderer could not initialise.', error);
        geometry?.dispose();
        material?.dispose();
        renderer?.dispose();
        renderer = null;
        return null;
      }).finally(() => {
        initialisePromise = null;
      });

      return initialisePromise;
    }

    function assemblyBounds(progress) {
      return {
        left: lerp(-1, X_MIN - 3.5, progress),
        right: lerp(9.6, X_MAX + 3.5, progress)
      };
    }

    function positionParticles(time, progress) {
      const phase = time * .22;
      const { left, right } = assemblyBounds(progress);
      const { palette, startColours, targetColours } = colourState;

      for (let i = 0; i < particles.length; i += 1) {
        const particle = particles[i];
        const jitteredX = particle.x + particle.xJitter;

        let assembled =
          smooth(left - 2.4, left + .4, jitteredX)
          * (1 - smooth(right - .4, right + 2.4, jitteredX));

        if (progress >= 1) assembled = 1;

        let x;
        let y;
        let z;
        let angle;

        const wobble = Math.sin(time * particle.speed + particle.phase);

        if (particle.kind !== 'cloud') {
          angle = TWIST * particle.x + particle.angle + phase;

          const rungAngle = particle.kind === 'rung'
            ? TWIST * particle.x + phase
            : angle;

          const scatter =
            (1 - assembled)
            * (
              .9
              + smooth(
                0,
                8,
                Math.max(left - particle.x, particle.x - right)
              ) * 1.1
            );

          x = particle.x + particle.scatterX * scatter * .9 + wobble * .12 * scatter;
          y = Math.cos(rungAngle) * particle.radius + particle.scatterY * scatter + wobble * .12 * scatter;
          z = Math.sin(rungAngle) * particle.radius + particle.scatterZ * scatter;
        } else {
          const cloudAngle =
            TWIST * particle.x
            + particle.angle
            + phase
            + time * .05 * particle.speed;

          const scatter = particle.cloudScatter;

          const cloudX = particle.x + particle.scatterX * scatter * .9 + wobble * .12 * scatter;
          const cloudY = Math.cos(cloudAngle) * particle.radius + particle.scatterY * scatter + wobble * .12 * scatter;
          const cloudZ = Math.sin(cloudAngle) * particle.radius + particle.scatterZ * scatter;

          let targetX;
          let targetY;
          let targetZ;

          if (particle.targetKind === 'strand') {
            const targetAngle =
              TWIST * particle.targetX
              + particle.targetAngle
              + phase;

            targetX = particle.targetX;
            targetY = Math.cos(targetAngle) * particle.targetRadius;
            targetZ = Math.sin(targetAngle) * particle.targetRadius;
          } else {
            const targetAngle = TWIST * particle.targetX + phase;

            targetX = particle.targetX;
            targetY = Math.cos(targetAngle) * particle.targetRadius;
            targetZ = Math.sin(targetAngle) * particle.targetRadius;
          }

          const localProgress = assembled * assembled * (3 - 2 * assembled);
          const lift = Math.sin(Math.PI * localProgress) * .9;

          x = lerp(cloudX, targetX, localProgress);
          y = lerp(cloudY, targetY, localProgress) + lift * particle.scatterY;
          z = lerp(cloudZ, targetZ, localProgress) + lift;

          angle = cloudAngle;
        }

        const twinkle = particle.kind === 'cloud'
          ? lerp(
            .75 + .45 * Math.sin(time * 2.2 * particle.speed + particle.phase),
            1,
            assembled
          )
          : 1;

        dummy.position.set(x, y, z);
        dummy.scale.setScalar(particle.size * twinkle);
        dummy.rotation.set(
          angle * .3,
          angle,
          particle.phase + time * .2 * (1 - assembled)
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        const violetMix =
          assembled > .15 && assembled < .7
            ? .28 * (1 - Math.abs(assembled - .42) / .28)
            : 0;

        const offset = i * 3;

        for (let channel = 0; channel < 3; channel += 1) {
          const base = lerp(
            startColours[offset + channel],
            targetColours[offset + channel],
            assembled
          );

          const violet = [
            palette.violet.r,
            palette.violet.g,
            palette.violet.b
          ][channel];

          colourArray[offset + channel] = lerp(base, violet, violetMix);
        }
      }

      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }

    function toScreen(point) {
      point.applyMatrix4(helix.matrixWorld).project(camera);

      return {
        x: (point.x * .5 + .5) * width,
        y: (-point.y * .5 + .5) * height,
        z: point.z
      };
    }

    function drawBracket(x, y, size, alpha) {
      const arm = size * .45;

      overlay.strokeStyle = `rgba(255,255,255,${alpha})`;
      overlay.lineWidth = 1.2;
      overlay.beginPath();

      overlay.moveTo(x - size, y - size + arm);
      overlay.lineTo(x - size, y - size);
      overlay.lineTo(x - size + arm, y - size);

      overlay.moveTo(x + size - arm, y - size);
      overlay.lineTo(x + size, y - size);
      overlay.lineTo(x + size, y - size + arm);

      overlay.moveTo(x + size, y + size - arm);
      overlay.lineTo(x + size, y + size);
      overlay.lineTo(x + size - arm, y + size);

      overlay.moveTo(x - size + arm, y + size);
      overlay.lineTo(x - size, y + size);
      overlay.lineTo(x - size, y + size - arm);

      overlay.stroke();
    }

    function drawMeasurements(progress) {
      helix.updateMatrixWorld();

      const { left, right } = assemblyBounds(progress);

      const visibilityForX = x => progress >= 1
        ? 1
        : smooth(left - 1.6, left - .3, x)
          * (1 - smooth(right + .3, right + 1.6, x));

      trackedNodes.forEach(node => {
        if (node.particleIndex === undefined) {
          node.visibility = 0;
          return;
        }
        mesh.getMatrixAt(node.particleIndex, matrix);
        vector.setFromMatrixPosition(matrix);
        node.screen = toScreen(vector);
        node.visibility = visibilityForX(node.x);
        if (node.screen.z < -1 || node.screen.z > 1) node.visibility = 0;
      });

      trackedLinks.forEach(([fromIndex, toIndex]) => {
        const from = trackedNodes[fromIndex];
        const to = trackedNodes[toIndex];
        const visibility = Math.min(from.visibility, to.visibility);

        if (visibility <= .02) return;

        const stronger = from.visibility >= to.visibility ? from : to;
        const weaker = stronger === from ? to : from;
        const linkProgress = smooth(0, 1, visibility);

        overlay.strokeStyle =
          `rgba(235,240,248,${.34 * Math.min(1, visibility * 1.5)})`;
        overlay.lineWidth = 1;
        overlay.beginPath();
        overlay.moveTo(stronger.screen.x, stronger.screen.y);
        overlay.lineTo(
          lerp(stronger.screen.x, weaker.screen.x, linkProgress),
          lerp(stronger.screen.y, weaker.screen.y, linkProgress)
        );
        overlay.stroke();
      });

      trackedNodes.forEach((node, index) => {
        if (node.visibility <= .02 || node.screen.z > 1) return;

        const alpha = Math.min(1, node.visibility * 1.2);

        overlay.globalAlpha = alpha;
        overlay.fillStyle = 'rgba(255,255,255,.9)';
        overlay.fillRect(node.screen.x - 2.25, node.screen.y - 2.25, 4.5, 4.5);

        if (node.bracket) {
          drawBracket(
            node.screen.x,
            node.screen.y,
            (index === 0 ? 17 : 12) * (1.5 - .5 * node.visibility),
            .72
          );
        }

        overlay.fillStyle = 'rgba(240,244,250,.76)';
        overlay.font =
          '11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
        overlay.fillText(
          node.label,
          node.screen.x + 18,
          node.screen.y + (index % 2 ? 17 : -8)
        );

        overlay.globalAlpha = 1;
      });

      const looseMarkerAlpha = 1 - smooth(.58, .88, progress);

      if (looseMarkerAlpha > 0) {
        overlay.strokeStyle =
          `rgba(255,255,255,${.55 * looseMarkerAlpha})`;
        overlay.lineWidth = 1;

        markedParticleIndices.forEach((particleIndex, index) => {
          mesh.getMatrixAt(particleIndex, matrix);
          vector.setFromMatrixPosition(matrix);

          const screen = toScreen(vector.clone());
          if (screen.z > 1) return;

          const size = 3 + (index % 3) * .8;

          overlay.strokeRect(
            screen.x - size,
            screen.y - size,
            size * 2,
            size * 2
          );
        });
      }
    }

    function syncViewport() {
      if (!renderer || !camera) return false;

      // CSS owns the overlay geometry. Read its committed screen rectangle,
      // but never write CSS width or height from the renderer.
      const rect = viewport.getBoundingClientRect();
      const nextWidth = Math.max(1, Math.round(rect.width));
      const nextHeight = Math.max(1, Math.round(rect.height));
      const nextPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);

      if (
        width === nextWidth
        && height === nextHeight
        && pixelRatio === nextPixelRatio
      ) {
        return true;
      }

      width = nextWidth;
      height = nextHeight;
      pixelRatio = nextPixelRatio;

      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);

      pixelWidth = glCanvas.width;
      pixelHeight = glCanvas.height;
      displayCanvas.width = pixelWidth;
      displayCanvas.height = pixelHeight;

      camera.aspect = width / height;
      const halfFov = THREE.MathUtils.degToRad(camera.fov * .5);
      const distance = 3.2 + Math.max(
        16.5 / (Math.tan(halfFov) * camera.aspect),
        4.5 / Math.tan(halfFov)
      );
      camera.position.set(-.5, .35, distance);
      camera.lookAt(-.5, .35, 0);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      return true;
    }

    function resize() {
      if (!active || !colourState || !syncViewport()) return;
      drawFrame(lastTime, lastProgress);
    }

    function drawFrame(time, progress) {
      if (!width || !height) return;

      positionParticles(time, progress);
      helix.rotation.y = Math.sin(time * .12) * .04;
      renderer.render(scene, camera);

      overlay.setTransform(1, 0, 0, 1, 0, 0);
      overlay.globalAlpha = 1;
      overlay.clearRect(0, 0, pixelWidth, pixelHeight);

      // Measurement projection is calculated in CSS pixels, then scaled once
      // into the overlay backing store.
      overlay.setTransform(
        pixelWidth / width,
        0,
        0,
        pixelHeight / height,
        0,
        0
      );
      drawMeasurements(progress);
    }

    function render(nowMilliseconds) {
      if (!active || !renderer) return;

      // requestAnimationFrame supplies the only animation clock. This avoids
      // mixing performance.now() with a browser-specific document timeline.
      if (animationStartTime === null) animationStartTime = nowMilliseconds;
      lastTime = Math.max(0, (nowMilliseconds - animationStartTime) / 1000);
      lastProgress = ease(clamp01(
        (lastTime - ASSEMBLY_DELAY_SECONDS) / ASSEMBLY_DURATION_SECONDS
      ));

      drawFrame(lastTime, lastProgress);
      animationFrame = window.requestAnimationFrame(render);
    }

    async function enter() {
      const entry = ++activation;
      active = true;
      root.classList.remove('is-fallback');

      const ready = await initialise();
      if (!active || entry !== activation) return;

      if (!ready) {
        root.classList.add('is-fallback');
        return;
      }

      if (animationFrame) {
        window.cancelAnimationFrame(animationFrame);
        animationFrame = 0;
      }

      lastTime = 0;
      lastProgress = reducedMotion ? 1 : 0;
      animationStartTime = null;

      // Wait for the browser to commit the newly visible fixed overlay before
      // measuring it. The first rendered frame therefore uses its final box.
      animationFrame = window.requestAnimationFrame(now => {
        animationFrame = 0;
        if (!active || entry !== activation) return;
        if (!syncViewport()) return;

        if (reducedMotion) {
          drawFrame(0, 1);
          return;
        }

        animationStartTime = now;
        drawFrame(0, 0);
        animationFrame = window.requestAnimationFrame(render);
      });
    }

    function exit() {
      activation += 1;
      active = false;

      if (animationFrame) {
        window.cancelAnimationFrame(animationFrame);
        animationFrame = 0;
      }
    }

    function destroy() {
      exit();

      mesh?.dispose?.();
      geometry?.dispose?.();
      material?.dispose?.();
      renderer?.dispose?.();

      renderer = null;
      width = height = pixelWidth = pixelHeight = pixelRatio = 0;
      animationStartTime = null;
      scene = null;
      camera = null;
      helix = null;
      mesh = null;
      geometry = null;
      material = null;
      colourArray = null;
      colourState = null;
      dummy = null;
      matrix = null;
      vector = null;
      particles = [];
      trackedNodes = [];
      trackedLinks = [];
      markedParticleIndices = [];
      initialisePromise = null;
    }

    return {
      preload,
      enter,
      exit,
      resize,
      destroy
    };
  }


export { createDnaTransition };
