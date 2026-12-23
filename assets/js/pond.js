import { motionPreference } from './motion-preference.js';
import { isNight, onThemeChange } from './theme.js';

// L'étang : une seule eau claire derrière toute la page, rendue en WebGL.
// Un fond de sable et de galets est généré une fois dans une texture qui se répète ; l'eau le
// déforme (réfraction), y pose ses caustiques et reflète le ciel, le soleil ou, la nuit, la lune
// et quelques étoiles. Le fond défile plus lentement que la page : on sent la profondeur.
// Le pointeur fait des ronds dans l'eau. Sans WebGL ou sans script, le dégradé CSS reste.

const MAX_RIPPLES = 10;
const LEVELS = 5;
const FLOOR_SIZE = 1024; // texture carrée, puissance de deux pour pouvoir se répéter en WebGL 1
const FLOOR_WORLD = 1400; // largeur d'une tuile du fond, en pixels CSS
const PARALLAX = 0.32; // le fond défile à un tiers de la vitesse de la page

const precision = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const vertexSource = `
attribute vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
`;

// Le fond du bassin, calculé une seule fois. Tout est périodique sur la tuile pour qu'elle se raccorde.
// R : luminance (sable, galets, ombres de contact), G : galets chauds (ocre), B : mousse.
const floorSource = `${precision}
uniform float uSize;

float hash1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p) {
	return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

float noise(vec2 p, float period) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash1(mod(i, period));
	float b = hash1(mod(i + vec2(1.0, 0.0), period));
	float c = hash1(mod(i + vec2(0.0, 1.0), period));
	float d = hash1(mod(i + vec2(1.0, 1.0), period));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 uv, float period) {
	float sum = 0.0;
	float amp = 0.5;
	for (int i = 0; i < 5; i++) {
		sum += amp * noise(uv * period, period);
		period *= 2.0;
		amp *= 0.5;
	}
	return sum / 0.96875;
}

// Galets : un caillou arrondi, de taille variable, posé dans chaque cellule (pas toutes) ;
// le sable reste visible entre eux. Ombré comme un dôme éclairé d'en haut à gauche.
// x : présence du galet, y : ombre de contact autour, z : teinte propre, w : éclairage.
vec4 pebbles(vec2 uv, float period, vec2 warp, float keep) {
	vec2 p = uv * period + warp;
	vec2 cell = floor(p);
	vec2 local = fract(p);
	vec4 result = vec4(0.0, 0.0, 0.0, 0.0);
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec2 offset = vec2(float(x), float(y));
			vec2 key = mod(cell + offset, period);
			vec2 h = hash2(key);
			float id = hash1(key + 17.0);
			if (id > keep) continue;
			vec2 delta = local - (offset + 0.25 + 0.5 * h);
			float angle = h.x * 6.2831853;
			vec2 axis = vec2(cos(angle), sin(angle));
			vec2 shaped = vec2(dot(delta, axis), dot(delta, vec2(-axis.y, axis.x)) * (1.25 + h.y * 0.5));
			float radius = 0.2 + 0.2 * fract(id * 13.7);
			float d = length(shaped) / radius;
			float body = 1.0 - smoothstep(0.86, 1.0, d);
			float contact = (1.0 - smoothstep(1.0, 1.45, d)) * (1.0 - body);
			if (body > result.x) {
				float dome = sqrt(max(0.0, 1.0 - d * d));
				float lit = dot(normalize(delta + 0.0001), normalize(vec2(-0.55, 0.65))) * (1.0 - dome);
				result = vec4(body, max(result.y, contact), fract(id * 7.31), lit);
			} else {
				result.y = max(result.y, contact);
			}
		}
	}
	return result;
}

void main() {
	vec2 uv = gl_FragCoord.xy / uSize;
	vec2 warp = vec2(fbm(uv, 4.0), fbm(uv + 0.5, 4.0)) * 1.6;

	// Sable : un lavis doux, de fines rides et du grain.
	float sand = fbm(uv, 6.0);
	float ridges = sin((uv.x * 22.0 + uv.y * 7.0 + fbm(uv, 3.0) * 2.4) * 6.2831853);
	float grain = noise(uv * 384.0, 384.0);
	float lum = 0.55 + (sand - 0.5) * 0.45 + ridges * 0.03 + (grain - 0.5) * 0.08;

	// Des galets en îlots, du gravier plus fin ailleurs.
	float cluster = smoothstep(0.42, 0.66, fbm(uv + 0.21, 3.0));
	vec4 big = pebbles(uv, 12.0, warp, 0.25 + 0.55 * cluster);
	vec4 small = pebbles(uv, 40.0, warp * 2.0, 0.12 + 0.3 * (1.0 - cluster));

	lum *= 1.0 - 0.22 * big.y - 0.12 * small.y;
	lum = mix(lum, 0.4 + big.z * 0.32 + big.w * 0.22, big.x);
	lum = mix(lum, 0.42 + small.z * 0.3 + small.w * 0.16, small.x * 0.85);

	float warm = max(big.x * step(0.66, big.z), small.x * step(0.72, small.z));
	float moss = smoothstep(0.52, 0.78, fbm(uv + 0.37, 5.0)) * (1.0 - big.x * 0.6);

	gl_FragColor = vec4(clamp(lum, 0.0, 1.0), warm, moss, 1.0);
}
`;

const fragmentSource = `${precision}
uniform vec2 uResolution;
uniform float uTime;
uniform float uScale;
uniform float uScroll;
uniform float uLightAmount;
uniform float uFloorVis;
uniform float uNight;
uniform vec4 uRipples[${MAX_RIPPLES}];
uniform vec3 uShade;
uniform vec3 uShadeDeep;
uniform vec3 uLight;
uniform vec3 uSky;
uniform vec3 uBed;
uniform sampler2D uFloor;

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

// Pente de la surface : la somme de cinq houles, des longues aux plus fines.
vec2 wave(vec2 x, vec2 dir, float span, float height, float speed, float t) {
	float k = 6.2831853 / span;
	return dir * (height * k * cos(dot(dir, x) * k - speed * t));
}

void main() {
	vec2 fragment = gl_FragCoord.xy;
	vec2 css = fragment / uScale;
	vec2 screen = fragment / uResolution;
	float t = uTime;

	// Ronds dans l'eau : l'anneau déplace le fond et incline la surface.
	vec2 rippleSlope = vec2(0.0);
	float glint = 0.0;
	for (int i = 0; i < ${MAX_RIPPLES}; i++) {
		vec4 ripple = uRipples[i];
		float age = t - ripple.z;
		if (age < 0.0 || age > 3.4 || ripple.w <= 0.0) continue;
		vec2 toFragment = fragment - ripple.xy;
		float dist = length(toFragment);
		float front = age * 230.0 * uScale;
		float band = exp(-pow((dist - front) / (48.0 * uScale), 2.0)) * exp(-age * 1.25) * ripple.w;
		float phase = (dist - front) * 0.1 / uScale;
		rippleSlope += normalize(toFragment + 0.0001) * cos(phase) * band;
		glint += band * 0.2 * (0.5 + 0.5 * sin(phase));
	}

	vec2 bend = css + 14.0 * vec2(sin(css.y / 190.0 + t * 0.21), cos(css.x / 230.0 - t * 0.17));
	vec2 slope = wave(bend, vec2(0.8, 0.6), 430.0, 5.0, 0.55, t)
		+ wave(bend, vec2(-0.53, 0.85), 270.0, 3.2, 0.75, t)
		+ wave(bend, vec2(0.2, -0.98), 125.0, 1.25, 1.2, t)
		+ wave(bend, vec2(-0.92, -0.38), 58.0, 0.42, 1.9, t)
		+ wave(bend, vec2(0.64, -0.77), 29.0, 0.17, 2.7, t);
	// Les vaguelettes fines portent les paillettes : de petits éclats, pas des taches.
	vec2 fineSlope = wave(bend, vec2(-0.92, -0.38), 58.0, 0.42, 1.9, t)
		+ wave(bend, vec2(0.64, -0.77), 29.0, 0.17, 2.7, t)
		+ wave(bend * 1.07, vec2(0.97, 0.24), 17.0, 0.09, 3.4, t)
		+ wave(bend, vec2(-0.3, 0.95), 11.0, 0.05, 4.1, t);
	slope += rippleSlope * 0.22;

	// Le fond, vu à travers l'eau : décalé par le défilement (parallaxe) et par la réfraction.
	vec2 refracted = css - vec2(0.0, uScroll) + slope * 55.0;
	vec4 floorSample = texture2D(uFloor, refracted / ${FLOOR_WORLD.toFixed(1)});

	// Caustiques posées sur le fond : elles suivent la parallaxe et ondulent avec la surface.
	float ct = t * 0.45;
	vec2 p = refracted / 360.0 + rippleSlope * 0.15;
	p += 0.24 * vec2(sin(p.y * 2.3 + ct * 1.1) + sin(p.y * 1.1 - ct * 0.7), cos(p.x * 2.1 - ct * 0.9) + cos(p.x * 0.9 + ct * 0.6));
	vec2 q = p * 1.7 + 3.7;
	q += 0.2 * vec2(sin(q.y * 2.9 - ct * 1.3), cos(q.x * 2.6 + ct * 1.2));
	float wide = pow(1.0 - smoothstep(0.0, 0.17, seam(p, ct)), 1.7);
	float fine = pow(1.0 - smoothstep(0.0, 0.11, seam(q, ct * 1.25)), 1.9);

	// Le corps de l'eau : plus sombre et plus dense vers le bas et les bords.
	float shade = smoothstep(0.0, 1.0, 0.5 + 0.28 * sin(screen.x * 2.4 + ct * 0.35) - screen.y * 0.45);
	vec3 colour = mix(uShade, uShadeDeep, shade * 0.6);

	// Le fond teinte l'eau : sable et galets en relief, galets ocre, un voile de mousse.
	float bedLum = floorSample.r;
	vec3 bedTint = mix(vec3(1.0), uBed / max(dot(uBed, vec3(0.3333)), 0.05), 0.28 + floorSample.g * 0.35);
	bedTint = mix(bedTint, bedTint * vec3(0.84, 0.98, 0.8), floorSample.b * 0.55);
	vec3 seen = colour * bedTint * (0.8 + 0.42 * bedLum);
	colour = mix(colour, seen, uFloorVis);

	float light = clamp((wide * 0.72 + fine * 0.38) * uLightAmount * (0.72 + 0.56 * bedLum * uFloorVis) + glint * max(uLightAmount, 0.35), 0.0, 1.0);
	colour = mix(colour, uLight, light * 0.72);

	// Reflet du ciel sur les pentes tournées vers la lumière.
	float sky = clamp(0.035 + dot(slope, vec2(-0.55, 0.7)) * 1.1, 0.0, 0.18);
	colour = mix(colour, uSky, sky * (1.0 - uNight * 0.45));

	// Soleil : des paillettes là où la surface renvoie la lumière vers nous.
	vec2 toSun = fineSlope + slope * 0.25 - vec2(-0.05, 0.07);
	float sparkle = smoothstep(0.7, 1.0, exp(-dot(toSun, toSun) / 0.00035));
	colour += uLight * sparkle * 0.22 * (1.0 - uNight) * uLightAmount;

	// Nuit : la lune se reflète en bas à droite, son disque tremble avec la houle,
	// un sillage de paillettes et quelques étoiles parsèment l'eau.
	if (uNight > 0.001) {
		vec2 view = uResolution / uScale;
		vec2 moon = vec2(view.x * 0.8, view.y * 1.04);
		vec2 wobble = css + slope * 180.0;
		float md = length((wobble - moon) * vec2(1.0, 0.8));
		float halo = exp(-md * md / (2.0 * 260.0 * 260.0));
		vec2 toMoon = fineSlope + slope * 0.2 - (moon - css) / 9000.0;
		float column = exp(-pow((css.x - moon.x) / min(210.0, view.x * 0.16), 2.0)) * smoothstep(-0.1, 0.6, css.y / view.y);
		float path = smoothstep(0.6, 1.0, exp(-dot(toMoon, toMoon) / 0.0003)) * column;

		vec2 starCoord = css + slope * 90.0;
		vec2 cell = floor(starCoord / 68.0);
		vec2 seed = hash2(cell + 41.0);
		vec2 starPos = (cell + 0.2 + 0.6 * seed) * 68.0;
		float twinkle = 0.55 + 0.45 * sin(t * (1.2 + seed.y * 2.0) + seed.x * 40.0);
		float star = step(0.84, seed.x) * smoothstep(1.7, 0.2, length(starCoord - starPos)) * twinkle;

		vec3 moonlight = mix(uLight, vec3(1.0, 0.97, 0.88), 0.55);
		colour += moonlight * (halo * 0.16 + path * 0.38 + star * 0.42) * uNight;
	}

	// Un vignettage léger, et un grain imperceptible contre les bandes de dégradé.
	vec2 centred = screen - 0.5;
	colour *= 1.0 - dot(centred, centred) * (0.16 + 0.22 * uNight);
	colour += (hash2(fragment).x - 0.5) / 255.0;
	gl_FragColor = vec4(colour, 1.0);
}
`;

// Le navigateur convertit lui-même les jetons oklch en RGB 0..1.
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
const lerp = (a, b, amount) => a + (b - a) * amount;

function compile(gl, type, source) {
	const shader = gl.createShader(type);
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		console.warn(gl.getShaderInfoLog(shader));
		gl.deleteShader(shader);
		return null;
	}
	return shader;
}

function link(gl, fragmentText) {
	const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
	const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentText);
	if (!vertex || !fragment) return null;
	const program = gl.createProgram();
	gl.attachShader(program, vertex);
	gl.attachShader(program, fragment);
	gl.bindAttribLocation(program, 0, 'aPosition');
	gl.linkProgram(program);
	return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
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

// Les couleurs des deux thèmes, lues d'un coup en basculant l'attribut le temps d'un calcul (sans rendu).
function readPalettes() {
	const root = document.documentElement;
	const current = root.dataset.theme;
	const read = (theme) => {
		root.dataset.theme = theme;
		return {
			levels: Array.from({ length: LEVELS }, (_, level) => ({
				shade: tokenToRgb(`--water-${level}`),
				deep: tokenToRgb(`--water-${level}-deep`),
			})),
			light: tokenToRgb('--water-caustic'),
			sky: tokenToRgb('--water-sky'),
			bed: tokenToRgb('--water-bed'),
		};
	};
	const palettes = { day: read('day'), night: read('night') };
	if (current) root.dataset.theme = current;
	else delete root.dataset.theme;
	return palettes;
}

// Lumière des caustiques et transparence jusqu'au fond, de la surface aux profondeurs.
const LIGHT = { day: [1, 0.85, 0.62, 0.3, 0.16], night: [0.34, 0.3, 0.24, 0.13, 0.07] };
const FLOOR_VIS = { day: [0.72, 0.62, 0.5, 0.3, 0.16], night: [0.6, 0.52, 0.4, 0.24, 0.12] };

function bakeFloor(gl, quad) {
	const program = link(gl, floorSource);
	const texture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	const flat = () => {
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 0, 0, 255]));
		return { texture, baked: false };
	};
	if (!program) return flat();

	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FLOOR_SIZE, FLOOR_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	const framebuffer = gl.createFramebuffer();
	gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
	if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		return flat();
	}
	gl.useProgram(program);
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.uniform1f(gl.getUniformLocation(program, 'uSize'), FLOOR_SIZE);
	gl.viewport(0, 0, FLOOR_SIZE, FLOOR_SIZE);
	gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	gl.deleteFramebuffer(framebuffer);
	gl.deleteProgram(program);
	return { texture, baked: true };
}

function startPond(pond) {
	const canvas = pond.querySelector('[data-pond-canvas]');
	const pauseButton = document.querySelector('[data-pond-pause]');
	const sections = [...document.querySelectorAll('[data-depth]')];
	if (!(canvas instanceof HTMLCanvasElement)) return;

	const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' });
	if (!gl) return;

	const quad = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
	gl.enableVertexAttribArray(0);

	const program = link(gl, fragmentSource);
	if (!program) return;
	const floor = bakeFloor(gl, quad);

	gl.useProgram(program);
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, floor.texture);

	const uniform = (name) => gl.getUniformLocation(program, name);
	gl.uniform1i(uniform('uFloor'), 0);
	const u = Object.fromEntries(
		['uResolution', 'uTime', 'uScale', 'uScroll', 'uLightAmount', 'uFloorVis', 'uNight', 'uRipples', 'uShade', 'uShadeDeep', 'uLight', 'uSky', 'uBed']
			.map((name) => [name, uniform(name)]),
	);

	const palettes = readPalettes();
	const ripples = new Float32Array(MAX_RIPPLES * 4);
	let nextRipple = 0;
	let scale = 1;
	let quality = 1; // baisse d'elle-même si l'appareil peine, pour rester fluide
	let depth = readDepth(sections);
	let night = isNight() ? 1 : 0;
	let nightTarget = night;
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
		scale = Math.min(window.devicePixelRatio || 1, 1.25) * quality;
		canvas.width = Math.max(1, Math.round(window.innerWidth * scale));
		canvas.height = Math.max(1, Math.round(window.innerHeight * scale));
		gl.viewport(0, 0, canvas.width, canvas.height);
	}

	function draw(time) {
		const low = Math.min(LEVELS - 1, Math.floor(depth));
		const high = Math.min(LEVELS - 1, low + 1);
		const amount = depth - low;
		const at = (theme) => ({
			shade: mix(palettes[theme].levels[low].shade, palettes[theme].levels[high].shade, amount),
			deep: mix(palettes[theme].levels[low].deep, palettes[theme].levels[high].deep, amount),
			light: lerp(LIGHT[theme][low], LIGHT[theme][high], amount),
			vis: lerp(FLOOR_VIS[theme][low], FLOOR_VIS[theme][high], amount),
		});
		const day = at('day');
		const dark = at('night');
		gl.uniform3fv(u.uShade, mix(day.shade, dark.shade, night));
		gl.uniform3fv(u.uShadeDeep, mix(day.deep, dark.deep, night));
		gl.uniform3fv(u.uLight, mix(palettes.day.light, palettes.night.light, night));
		gl.uniform3fv(u.uSky, mix(palettes.day.sky, palettes.night.sky, night));
		gl.uniform3fv(u.uBed, mix(palettes.day.bed, palettes.night.bed, night));
		gl.uniform1f(u.uLightAmount, lerp(day.light, dark.light, night));
		gl.uniform1f(u.uFloorVis, floor.baked ? lerp(day.vis, dark.vis, night) : 0);
		gl.uniform1f(u.uNight, night);
		gl.uniform2f(u.uResolution, canvas.width, canvas.height);
		gl.uniform1f(u.uTime, time);
		gl.uniform1f(u.uScale, scale);
		gl.uniform1f(u.uScroll, (window.scrollY * PARALLAX) % FLOOR_WORLD);
		gl.uniform4fv(u.uRipples, ripples);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	}

	let frame = 0;
	let paused = false;
	let lastFrame = 0;
	let slowFrames = 0;
	let sampledFrames = 0;
	const stillTime = 8;
	const isStill = () => motionPreference.matches || paused;

	// Si l'eau coûte trop cher (images trop lentes pendant plusieurs secondes), elle se dessine
	// en un peu moins de pixels : à travers l'eau, la différence ne se voit presque pas.
	function watchPace(stamp) {
		if (lastFrame) {
			const elapsed = stamp - lastFrame;
			if (elapsed < 200) {
				sampledFrames++;
				if (elapsed > 24) slowFrames++;
			}
			if (sampledFrames >= 120) {
				if (slowFrames > 60 && quality > 0.55) { quality = Math.max(0.55, quality - 0.15); resize(); }
				sampledFrames = 0;
				slowFrames = 0;
			}
		}
		lastFrame = stamp;
	}

	function loop(stamp) {
		frame = 0;
		if (isStill() || document.hidden) { lastFrame = 0; return; }
		watchPace(stamp);
		if (night !== nightTarget) {
			night += (nightTarget - night) * 0.06;
			if (Math.abs(nightTarget - night) < 0.002) night = nightTarget;
		}
		draw(now());
		frame = requestAnimationFrame(loop);
	}

	function render() {
		if (frame) cancelAnimationFrame(frame);
		frame = 0;
		lastFrame = 0;
		if (isStill()) {
			night = nightTarget;
			draw(motionPreference.matches ? stillTime : now());
			return;
		}
		frame = requestAnimationFrame(loop);
	}

	resize();
	document.documentElement.classList.add('has-pond-light');
	render();

	onThemeChange((toNight, instant) => {
		nightTarget = toNight ? 1 : 0;
		if (instant || isStill()) { night = nightTarget; draw(isStill() && motionPreference.matches ? stillTime : now()); }
	});

	window.addEventListener('resize', () => { resize(); render(); });
	window.addEventListener('scroll', () => {
		depth = readDepth(sections);
		if (isStill()) draw(motionPreference.matches ? stillTime : now());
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
