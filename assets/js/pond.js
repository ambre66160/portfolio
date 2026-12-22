import { motionPreference } from './motion-preference.js';

// L'étang : une seule eau claire derrière toute la page. Les reflets de lumière sont générés
// en WebGL et le pointeur fait des ronds dans l'eau. Sans WebGL ou sans script, le dégradé CSS reste.

const MAX_RIPPLES = 10;
const LEVELS = 5;

const vertexSource = `
attribute vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
`;

const fragmentSource = `
precision mediump float;
uniform vec2 uResolution;
uniform float uTime;
uniform float uScale;
uniform float uLightAmount;
uniform vec4 uRipples[${MAX_RIPPLES}];
uniform vec3 uShade;
uniform vec3 uShadeDeep;
uniform vec3 uLight;

vec2 hash2(vec2 p) {
	p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
	return fract(sin(p) * 43758.5453);
}

// Écart entre les deux cellules les plus proches : mince sur les arêtes, comme un filet de lumière.
float seam(vec2 p, float t) {
	vec2 cell = floor(p);
	vec2 local = fract(p);
	float nearest = 8.0;
	float second = 8.0;
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec2 offset = vec2(float(x), float(y));
			vec2 point = hash2(cell + offset);
			point = 0.5 + 0.42 * sin(t + 6.2831 * point);
			vec2 delta = offset + point - local;
			float d = dot(delta, delta);
			if (d < nearest) { second = nearest; nearest = d; }
			else if (d < second) { second = d; }
		}
	}
	return sqrt(second) - sqrt(nearest);
}

void main() {
	vec2 fragment = gl_FragCoord.xy;
	vec2 displacement = vec2(0.0);
	float glint = 0.0;
	for (int i = 0; i < ${MAX_RIPPLES}; i++) {
		vec4 ripple = uRipples[i];
		float age = uTime - ripple.z;
		if (age < 0.0 || age > 3.4 || ripple.w <= 0.0) continue;
		vec2 toFragment = fragment - ripple.xy;
		float dist = length(toFragment);
		float front = age * 230.0 * uScale;
		float band = exp(-pow((dist - front) / (48.0 * uScale), 2.0)) * exp(-age * 1.25) * ripple.w;
		displacement += normalize(toFragment + 0.0001) * sin((dist - front) * 0.1 / uScale) * band * 0.032;
		glint += band * 0.2 * (0.5 + 0.5 * sin((dist - front) * 0.1 / uScale));
	}

	float t = uTime * 0.45;
	vec2 uv = fragment / (min(uResolution.x, uResolution.y) + 1.0);
	vec2 p = uv * 2.6 + displacement;
	// Deux houles croisées courbent les cellules : des filets, pas des polygones.
	p += 0.24 * vec2(sin(p.y * 2.3 + t * 1.1) + sin(p.y * 1.1 - t * 0.7), cos(p.x * 2.1 - t * 0.9) + cos(p.x * 0.9 + t * 0.6));
	vec2 q = p * 1.7 + 3.7;
	q += 0.2 * vec2(sin(q.y * 2.9 - t * 1.3), cos(q.x * 2.6 + t * 1.2));

	float wide = pow(1.0 - smoothstep(0.0, 0.17, seam(p, t)), 1.7);
	float fine = pow(1.0 - smoothstep(0.0, 0.11, seam(q, t * 1.25)), 1.9);
	float light = clamp((wide * 0.78 + fine * 0.4) * uLightAmount + glint * max(uLightAmount, 0.35), 0.0, 1.0);

	vec2 screen = fragment / uResolution;
	float shade = smoothstep(0.0, 1.0, 0.5 + 0.28 * sin(screen.x * 2.4 + t * 0.35) - screen.y * 0.45);
	vec3 colour = mix(uShade, uShadeDeep, shade * 0.6);
	colour = mix(colour, uLight, light * 0.8);
	gl_FragColor = vec4(colour, 1.0);
}
`;

// Le navigateur convertit lui-même les jetons oklch en RGB linéaire 0..1.
function tokenToRgb(name) {
	const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
	const probe = document.createElement('canvas');
	probe.width = probe.height = 1;
	const context = probe.getContext('2d', { willReadFrequently: true });
	if (!context || !value) return [0.75, 0.9, 0.88];
	context.fillStyle = value;
	context.fillRect(0, 0, 1, 1);
	const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
	return [r / 255, g / 255, b / 255];
}

const mix = (a, b, amount) => a.map((value, index) => value + (b[index] - value) * amount);

function compile(gl, type, source) {
	const shader = gl.createShader(type);
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		gl.deleteShader(shader);
		return null;
	}
	return shader;
}

// Profondeur continue, de 0 (surface) à LEVELS - 1 (le fond), selon la section au centre de l'écran.
function readDepth(sections) {
	const middle = window.innerHeight / 2;
	const centres = sections.map((section) => {
		const bounds = section.getBoundingClientRect();
		return { level: Number(section.dataset.depth), centre: bounds.top + bounds.height / 2 };
	});
	if (!centres.length) return 0;
	if (middle <= centres[0].centre) return centres[0].level;
	for (let index = 1; index < centres.length; index++) {
		const previous = centres[index - 1];
		const current = centres[index];
		if (middle <= current.centre) {
			const amount = (middle - previous.centre) / Math.max(1, current.centre - previous.centre);
			return previous.level + (current.level - previous.level) * amount;
		}
	}
	return centres.at(-1).level;
}

function startPond(pond) {
	const canvas = pond.querySelector('[data-pond-canvas]');
	const pauseButton = document.querySelector('[data-pond-pause]');
	const sections = [...document.querySelectorAll('[data-depth]')];
	if (!(canvas instanceof HTMLCanvasElement)) return;

	const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' });
	if (!gl) return;
	const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
	const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
	if (!vertex || !fragment) return;
	const program = gl.createProgram();
	gl.attachShader(program, vertex);
	gl.attachShader(program, fragment);
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
	gl.useProgram(program);

	const buffer = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
	const position = gl.getAttribLocation(program, 'aPosition');
	gl.enableVertexAttribArray(position);
	gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

	const uniform = (name) => gl.getUniformLocation(program, name);
	const uResolution = uniform('uResolution');
	const uTime = uniform('uTime');
	const uScale = uniform('uScale');
	const uLightAmount = uniform('uLightAmount');
	const uRipples = uniform('uRipples');
	const uShade = uniform('uShade');
	const uShadeDeep = uniform('uShadeDeep');
	gl.uniform3fv(uniform('uLight'), tokenToRgb('--color-light'));

	const levels = Array.from({ length: LEVELS }, (_, level) => ({
		shade: tokenToRgb(`--water-${level}`),
		deep: tokenToRgb(`--water-${level}-deep`),
		light: [1, 0.85, 0.62, 0.3, 0.16][level],
	}));

	const ripples = new Float32Array(MAX_RIPPLES * 4);
	let nextRipple = 0;
	let scale = 1;
	let depth = readDepth(sections);
	const startedAt = performance.now();
	const now = () => (performance.now() - startedAt) / 1000;

	function addRipple(clientX, clientY, strength) {
		const offset = nextRipple * 4;
		ripples[offset] = clientX * scale;
		ripples[offset + 1] = (window.innerHeight - clientY) * scale;
		ripples[offset + 2] = now();
		ripples[offset + 3] = strength;
		nextRipple = (nextRipple + 1) % MAX_RIPPLES;
	}

	function resize() {
		scale = Math.min(window.devicePixelRatio || 1, 1.25);
		canvas.width = Math.max(1, Math.round(window.innerWidth * scale));
		canvas.height = Math.max(1, Math.round(window.innerHeight * scale));
		gl.viewport(0, 0, canvas.width, canvas.height);
	}

	function draw(time) {
		const low = Math.min(LEVELS - 1, Math.floor(depth));
		const high = Math.min(LEVELS - 1, low + 1);
		const amount = depth - low;
		gl.uniform3fv(uShade, mix(levels[low].shade, levels[high].shade, amount));
		gl.uniform3fv(uShadeDeep, mix(levels[low].deep, levels[high].deep, amount));
		gl.uniform1f(uLightAmount, levels[low].light + (levels[high].light - levels[low].light) * amount);
		gl.uniform2f(uResolution, canvas.width, canvas.height);
		gl.uniform1f(uTime, time);
		gl.uniform1f(uScale, scale);
		gl.uniform4fv(uRipples, ripples);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	}

	let frame = 0;
	let paused = false;
	const stillTime = 8;
	const isStill = () => motionPreference.matches || paused;

	function loop() {
		frame = 0;
		if (isStill() || document.hidden) return;
		draw(now());
		frame = requestAnimationFrame(loop);
	}

	function render() {
		if (frame) cancelAnimationFrame(frame);
		frame = 0;
		if (isStill()) {
			draw(motionPreference.matches ? stillTime : now());
			return;
		}
		loop();
	}

	resize();
	document.documentElement.classList.add('has-pond-light');
	render();

	window.addEventListener('resize', () => { resize(); render(); });
	window.addEventListener('scroll', () => {
		depth = readDepth(sections);
		if (isStill()) render();
	}, { passive: true });
	document.addEventListener('visibilitychange', render);
	motionPreference.addEventListener('change', () => {
		if (pauseButton) pauseButton.hidden = motionPreference.matches;
		render();
	});

	if (pauseButton) {
		pauseButton.hidden = motionPreference.matches;
		pauseButton.addEventListener('click', () => {
			paused = !paused;
			pauseButton.setAttribute('aria-pressed', String(paused));
			pauseButton.textContent = paused ? 'Remettre l’étang en mouvement' : 'Mettre l’étang en pause';
			document.documentElement.classList.toggle('is-pond-paused', paused);
			render();
		});
	}

	let lastMove = 0;
	window.addEventListener('pointermove', (event) => {
		if (isStill()) return;
		const time = performance.now();
		if (time - lastMove < 110) return;
		lastMove = time;
		addRipple(event.clientX, event.clientY, 0.5);
	}, { passive: true });
	window.addEventListener('pointerdown', (event) => {
		if (isStill()) return;
		addRipple(event.clientX, event.clientY, 1.15);
	}, { passive: true });

	// Une goutte tombe dans l'eau à l'arrivée : c'est elle qui fait remonter le nom.
	if (!motionPreference.matches) {
		window.setTimeout(() => addRipple(window.innerWidth * 0.5, window.innerHeight * 0.42, 1.4), 200);
	}
}

document.querySelectorAll('[data-pond]').forEach(startPond);
