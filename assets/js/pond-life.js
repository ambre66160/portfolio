import { motionPreference } from './motion-preference.js';
import { isNight, onThemeChange } from './theme.js';

// La vie de l'étang, dessinée sur un canevas fixe au-dessus de l'eau et sous le contenu.
// Des koïs nagent dans l'écran, des nénuphars (certains fleuris, l'un avec une grenouille)
// défilent avec la page, des pétales dérivent et une libellule passe de temps en temps.
// Un clic sur l'eau jette quelques miettes : les koïs les plus proches viennent les manger.
// La nuit, un voile de lune bleuit la scène et des lucioles s'allument au-dessus de l'eau.
// Mouvement réduit : une scène immobile. Bouton pause : la scène se fige.

const canvas = document.querySelector('[data-pond-life]');
const TAU = Math.PI * 2;

function seeded(seed) {
	let value = seed >>> 0;
	return () => {
		value += 0x6d2b79f5;
		let t = value;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function readColours() {
	const style = getComputedStyle(document.documentElement);
	const get = (name) => style.getPropertyValue(name).trim();
	return {
		orange: get('--pond-koi-orange'), orangeDeep: get('--pond-koi-orange-deep'),
		red: get('--pond-koi-red'), redDeep: get('--pond-koi-red-deep'), gold: get('--pond-koi-gold'),
		white: get('--pond-koi-white'), ink: get('--pond-koi-ink'),
		shade: get('--pond-koi-shade'), shadow: get('--pond-shadow'),
		pad: get('--pond-pad'), padDeep: get('--pond-pad-deep'), padVein: get('--pond-pad-vein'),
		lotus: get('--pond-lotus'), lotusDeep: get('--pond-lotus-deep'), lotusHeart: get('--pond-lotus-heart'),
		frogSkin: get('--pond-frog-skin'), frogLight: get('--pond-frog-light'), frogDark: get('--pond-frog-dark'),
		frogRidge: get('--pond-frog-ridge'), frogIris: get('--pond-frog-iris'),
		petal: get('--pond-petal'), wing: get('--pond-wing'), dragonfly: get('--pond-dragonfly'),
		ring: get('--pond-ring'), food: get('--pond-food'),
		moonVeil: get('--pond-moon-veil'), firefly: get('--pond-firefly'),
		leaf: get('--pond-leaf'), leafDeep: get('--pond-leaf-deep'), leafLight: get('--pond-leaf-light'),
		leafUnder: get('--pond-leaf-under'), leafOld: get('--pond-leaf-old'),
	};
}

// Les robes, d'après la planche de référence de l'utilisatrice : des koïs orange au filet d'écailles,
// des blancs nacrés ombrés de lavande aux plaques rouges faites de touches en forme d'écaille,
// un peu d'encre (sumi) et un koï papillon aux longues nageoires orange et or.
// Chaque tache : position le long du corps (t), décalage sur le côté (side, -1 à 1),
// demi-longueur en part du corps (along), demi-largeur en part de la largeur locale (across), couleur.
const spot = (t, side, along, across, colour) => ({ t, side, along, across, colour });
const SPOT_COLOURS = ['red', 'orange', 'white', 'ink'];
const DEEP = { orange: 'orangeDeep', red: 'redDeep', white: 'shade', ink: 'ink', gold: 'orangeDeep' };
// Les variétés, vues de dessus. Les plaques s'arrêtent avant le bord du dos (across < 1) :
// sur un vrai koï, le rouge couvre le dos et laisse le bas des flancs blanc.
const PATTERNS = [
	{ // Orenji ogon : orange métallique uni, le filet des écailles brille
		base: 'orange', fin: 'orange', tip: 'gold', metallic: true, sheen: 0.42, spots: [],
	},
	{ // Kohaku : blanc, grandes plaques rouges aux bords nets
		base: 'white', fin: 'white', tip: 'shade', sheen: 0.26,
		spots: [spot(0.075, 0, 0.06, 0.78, 'red'), spot(0.34, 0.12, 0.13, 0.86, 'red'), spot(0.6, -0.14, 0.09, 0.76, 'red')],
	},
	{ // Ogon papillon : longues nageoires qui passent de l'orange à l'or
		base: 'orange', fin: 'orange', tip: 'gold', metallic: true, sheen: 0.38, long: true, spots: [],
	},
	{ // Taishō sanke : blanc, rouge et touches d'encre (sumi), nageoires rayées
		base: 'white', fin: 'white', tip: 'shade', sheen: 0.26, stripes: true,
		spots: [spot(0.08, 0.05, 0.055, 0.76, 'red'), spot(0.41, -0.1, 0.14, 0.86, 'red'), spot(0.27, -0.55, 0.035, 0.4, 'ink'), spot(0.52, 0.5, 0.04, 0.42, 'ink'), spot(0.67, -0.3, 0.03, 0.34, 'ink')],
	},
	{ // Tanchō : un seul rond rouge sur la tête
		base: 'white', fin: 'white', tip: 'shade', sheen: 0.28,
		spots: [spot(0.07, 0, 0.042, 0.58, 'red')],
	},
	{ // Beni : orange, le dos marbré de rouge
		base: 'orange', fin: 'orange', tip: 'gold', sheen: 0.3,
		spots: [spot(0.22, 0.12, 0.08, 0.7, 'red'), spot(0.38, -0.18, 0.09, 0.72, 'red'), spot(0.55, 0.14, 0.075, 0.62, 'red'), spot(0.68, -0.1, 0.05, 0.5, 'red')],
	},
];

// Points de départ répartis dans l'écran, pour que les koïs ne partent pas en grappe.
const SLOTS = [[0.14, 0.25], [0.55, 0.2], [0.88, 0.35], [0.3, 0.82], [0.66, 0.78], [0.92, 0.85]];
const SCALE_ROWS = 26;

function createKoi(rand, index, width, height, scale) {
	const len = lerp(125, 180, rand()) * scale;
	const count = 18;
	const angle = rand() * TAU;
	const slot = SLOTS[index % SLOTS.length];
	const x = (slot[0] + lerp(-0.05, 0.05, rand())) * width;
	const y = (slot[1] + lerp(-0.05, 0.05, rand())) * height;
	const seg = len / (count - 1);
	const pattern = PATTERNS[index % PATTERNS.length];

	// Les écailles, en coordonnées du corps : t le long de l'épine, c sur la largeur (-1 à 1),
	// en quinconce. Chacune note la couleur de la plaque qui la couvre, pour son liseré.
	const cells = [];
	for (let row = 0; row < SCALE_ROWS; row++) {
		const t = lerp(0.19, 0.84, row / (SCALE_ROWS - 1));
		const offsets = row % 2 ? [-0.84, -0.56, -0.28, 0, 0.28, 0.56, 0.84] : [-0.7, -0.42, -0.14, 0.14, 0.42, 0.7];
		for (const c of offsets) {
			let colour = -1;
			for (const item of pattern.spots) {
				const dt = (t - item.t) / item.along;
				const ds = (c - item.side) / item.across;
				if (dt * dt + ds * ds < 1) colour = SPOT_COLOURS.indexOf(item.colour);
			}
			cells.push(t, c, colour);
		}
	}

	return {
		len, seg, angle, x, y,
		speed: lerp(0.45, 0.72, rand()) * Math.max(0.75, scale),
		boost: 0,
		depth: 0,
		turn: 0,
		dodge: false,
		turnSide: rand() < 0.5 ? -1 : 1,
		turnUntil: 0,
		phase: rand() * 100,
		swim: rand() * TAU,
		pattern,
		cells: Float32Array.from(cells),
		cellCount: cells.length / 3,
		edges: pattern.spots.map(() => Array.from({ length: 18 }, () => lerp(0.93, 1.07, rand()))),
		gradients: {},
		shape: {
			n: count,
			left: new Float32Array(count * 2),
			right: new Float32Array(count * 2),
			widths: new Float32Array(count),
			dirs: new Float32Array(count),
			noseX: 0, noseY: 0, forward: 0, max: 0,
		},
		points: Array.from({ length: count }, (_, i) => ({ x: x - Math.cos(angle) * seg * i, y: y - Math.sin(angle) * seg * i })),
		body: Array.from({ length: count }, () => ({ x: 0, y: 0 })),
	};
}

// Silhouette vue de dessus : museau arrondi et franc, épaules pleines au tiers avant,
// puis un fuseau régulier jusqu'au pédoncule de la queue.
function bodyWidth(t, max) {
	if (t < 0.1) return max * lerp(0.64, 0.9, smooth(t / 0.1));
	if (t < 0.3) return max * lerp(0.9, 1, smooth((t - 0.1) / 0.2));
	if (t < 0.9) return max * lerp(1, 0.2, smooth((t - 0.3) / 0.6));
	return max * lerp(0.2, 0.16, (t - 0.9) / 0.1);
}

if (canvas) {
	const ctx = canvas.getContext('2d');
	let colours = readColours();
	let width = 0;
	let height = 0;
	let ratio = 1;
	let scale = 1;
	let koi = [];
	let pads = [];
	let petals = [];
	let food = [];
	let rings = [];
	let fly = null;
	let nextFly = 6;
	let pointer = { x: -999, y: -999, at: 0 };
	let paused = false;
	let frame = 0;
	let last = 0;
	let clock = 0;
	let night = isNight() ? 1 : 0;
	let nightTarget = night;
	let fireflies = [];
	let glowSprite = null;
	const isStill = () => motionPreference.matches || paused;

	function buildPads() {
		const rand = seeded(2026);
		const page = Math.max(document.documentElement.scrollHeight, height);
		const step = width < 768 ? 520 : 440;
		const list = [];
		let side = 1;
		for (let y = 140; y < page - 80; y += step * lerp(0.8, 1.2, rand())) {
			const r = lerp(48, 92, rand()) * scale;
			const inset = lerp(-0.25, 0.55, rand()) * r;
			const x = side > 0 ? width - inset : inset;
			const flower = rand();
			list.push({
				x, y, r,
				angle: rand() * TAU,
				phase: rand() * TAU,
				seed: Math.floor(rand() * 1e9),
				lotus: flower < 0.38,
				bud: flower >= 0.38 && flower < 0.6,
				frog: false,
			});
			side *= -1;
		}
		// Une petite grenouille sur le nénuphar le plus haut à droite.
		const perch = list.find((pad) => pad.x > width / 2 && !pad.lotus);
		if (perch) { perch.frog = true; perch.bud = false; perch.r = Math.max(perch.r, 78 * scale); }
		pads = list;
	}

	function buildPetals() {
		const rand = seeded(77);
		petals = Array.from({ length: width < 768 ? 5 : 9 }, () => ({
			x: rand() * width,
			y: rand() * height,
			rot: rand() * TAU,
			spin: lerp(-0.4, 0.4, rand()),
			drift: lerp(0.12, 0.3, rand()),
			sway: rand() * TAU,
			size: lerp(6, 11, rand()) * Math.max(0.8, scale),
		}));
	}

	function buildFireflies() {
		const rand = seeded(303);
		fireflies = Array.from({ length: width < 768 ? 7 : 12 }, () => ({
			x: rand() * width,
			y: rand() * height,
			heading: rand() * TAU,
			speed: lerp(0.18, 0.42, rand()),
			phase: rand() * TAU,
			pulse: lerp(0.5, 1.1, rand()),
			size: lerp(0.8, 1.25, rand()),
		}));
	}

	// Un halo doux, dessiné une fois puis réutilisé : chaque luciole ne coûte qu'une copie d'image.
	function buildGlow() {
		const size = 64;
		const sprite = document.createElement('canvas');
		sprite.width = sprite.height = size;
		const g = sprite.getContext('2d');
		const halo = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
		halo.addColorStop(0, colours.firefly);
		halo.addColorStop(1, 'transparent');
		g.globalAlpha = 0.45;
		g.fillStyle = halo;
		g.fillRect(0, 0, size, size);
		const core = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size * 0.09);
		core.addColorStop(0, colours.firefly);
		core.addColorStop(1, 'transparent');
		g.globalAlpha = 1;
		g.fillStyle = core;
		g.fillRect(0, 0, size, size);
		glowSprite = sprite;
	}

	function drawFireflies(dt) {
		if (night < 0.01) return;
		if (!glowSprite) buildGlow();
		ctx.save();
		ctx.globalCompositeOperation = 'lighter';
		for (const bug of fireflies) {
			if (dt > 0) {
				bug.heading += Math.sin(clock * 0.6 + bug.phase) * 0.9 * dt + (Math.random() - 0.5) * 0.6 * dt;
				bug.x += Math.cos(bug.heading) * bug.speed * dt * 60;
				bug.y += Math.sin(bug.heading) * bug.speed * dt * 60 - Math.sin(clock * 1.3 + bug.phase) * 0.12 * dt * 60;
				if (bug.x < -30) bug.x = width + 30;
				if (bug.x > width + 30) bug.x = -30;
				if (bug.y < -30) bug.y = height + 30;
				if (bug.y > height + 30) bug.y = -30;
			}
			// Elles s'allument et s'éteignent lentement, chacune à son rythme.
			const blink = dt > 0 ? Math.pow(0.5 + 0.5 * Math.sin(clock * bug.pulse + bug.phase), 2.2) : 0.7;
			const size = 46 * bug.size * Math.max(0.8, scale);
			ctx.globalAlpha = night * (0.12 + blink * 0.88);
			ctx.drawImage(glowSprite, bug.x - size / 2, bug.y - size / 2, size, size);
		}
		ctx.restore();
	}

	function resize() {
		ratio = Math.min(window.devicePixelRatio || 1, 2);
		width = window.innerWidth;
		height = window.innerHeight;
		scale = width < 768 ? 0.68 : 1;
		canvas.width = Math.round(width * ratio);
		canvas.height = Math.round(height * ratio);
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		if (!koi.length) {
			const rand = seeded(5);
			koi = Array.from({ length: width < 900 ? 4 : 6 }, (_, i) => createKoi(rand, i, width, height, scale));
		}
		buildPads();
		buildPetals();
		buildFireflies();
	}

	/* Les zones de texte : les koïs les contournent comme des rochers.
	 * Rectangles mesurés en coordonnées de la page, recalculés quand la mise en page change. */
	const ZONE_SELECTOR = [
		'.projects-nav', '.site-footer', '.water-pause', 'h1', 'h2', 'h3',
		'main p', 'main ul', 'main ol', 'main dl', 'main form', 'main figure:not(.lily)', 'main address',
		'.surface p', '.surface__actions',
		'.panel', '.pad-card', '.drift-card', '.station', '.about__copy', '.floor', '.case-meta', '.case-template > section',
	].join(',');
	const CONTAINERS = '.projects-nav, .site-footer, .panel, .pad-card, .drift-card, .station, .about__copy, .floor, .case-meta, .case-template > section, .surface__actions, .lily';
	const MAX_ZONES = 200;
	const zones = new Float32Array(MAX_ZONES * 4);
	let zoneCount = 0;
	const AVOID_TURNS = [0.45, 0.9, 1.4, 2, 2.7];
	const MAX_BEND = 0.13; // pliure maximale entre deux vertèbres, en radians
	const WAVE = 5.2; // longueur de l'onde de nage : un peu moins d'une onde sur le corps

	function buildZones() {
		zoneCount = 0;
		const pad = 18 * scale;
		const top = window.scrollY;
		for (const node of document.querySelectorAll(ZONE_SELECTOR)) {
			if (zoneCount >= MAX_ZONES) break;
			if (node.parentElement?.closest(CONTAINERS)) continue;
			const r = node.getBoundingClientRect();
			if (r.width < 4 || r.height < 4) continue;
			const o = zoneCount * 4;
			zones[o] = r.left - pad;
			zones[o + 1] = r.top + top - pad;
			zones[o + 2] = r.right + pad;
			zones[o + 3] = r.bottom + top + pad;
			zoneCount++;
		}
	}

	// Index de la zone qui contient ce point de l'écran, ou -1.
	function zoneAt(x, y) {
		const py = y + window.scrollY;
		for (let k = 0; k < zoneCount; k++) {
			const o = k * 4;
			if (x >= zones[o] && x <= zones[o + 2] && py >= zones[o + 1] && py <= zones[o + 3]) return k;
		}
		return -1;
	}

	// Le chemin devant la tête, à mi-distance et au bout, est-il libre ?
	function probe(head, angle, ahead) {
		const cx = Math.cos(angle) * ahead;
		const cy = Math.sin(angle) * ahead;
		return blocked(head.x + cx, head.y + cy) || blocked(head.x + cx * 0.6, head.y + cy * 0.6) || blocked(head.x + cx * 0.25, head.y + cy * 0.25);
	}

	const blocked = (x, y) => x < 8 || x > width - 8 || y < 8 || y > height - 8 || zoneAt(x, y) >= 0;

	// Place un koï dans l'eau libre (au départ ou s'il se retrouve coincé).
	function relocate(fish) {
		for (let tries = 0; tries < 80; tries++) {
			const x = lerp(0.05, 0.95, Math.random()) * width;
			const y = lerp(0.08, 0.95, Math.random()) * height;
			if (blocked(x, y) || blocked(x - Math.cos(fish.angle) * fish.len, y - Math.sin(fish.angle) * fish.len)) continue;
			fish.x = x;
			fish.y = y;
			for (let i = 0; i < fish.points.length; i++) {
				fish.points[i].x = x - Math.cos(fish.angle) * fish.seg * i;
				fish.points[i].y = y - Math.sin(fish.angle) * fish.seg * i;
			}
			return;
		}
	}

	let zoneTimer = 0;
	const scheduleZones = () => {
		clearTimeout(zoneTimer);
		zoneTimer = setTimeout(() => { buildZones(); if (isStill()) draw(0); }, 180);
	};

	/* Comportement des koïs */
	function steer(fish, dt) {
		const k = dt * 60;
		const head = fish.points[0];
		let desired = fish.angle + Math.sin(clock * 0.3 + fish.phase) * 0.75 + Math.sin(clock * 0.71 + fish.phase * 2) * 0.35;
		let pull = 0.012;

		if (fish.x < 0 || fish.x > width || fish.y < 0 || fish.y > height) {
			desired = Math.atan2(height / 2 - fish.y, width / 2 - fish.x);
			pull = 0.04;
		}

		let target = null;
		let best = 420;
		for (const pellet of food) {
			const d = Math.hypot(pellet.x - head.x, pellet.y - head.y);
			if (d < best) { best = d; target = pellet; }
		}
		if (target) {
			desired = Math.atan2(target.y - head.y, target.x - head.x);
			pull = 0.06;
			fish.boost = Math.max(fish.boost, 0.9);
			if (best < fish.len * 0.1) {
				food.splice(food.indexOf(target), 1);
				rings.push({ x: target.x, y: target.y, born: clock, size: 26 });
			}
		}

		const away = Math.hypot(pointer.x - head.x, pointer.y - head.y);
		if (away < 90 * scale && clock - pointer.at < 0.6) {
			desired = Math.atan2(head.y - pointer.y, head.x - pointer.x);
			pull = 0.08;
			fish.boost = 1.6;
		}

		for (const other of koi) {
			if (other === fish) continue;
			const d = Math.hypot(other.x - fish.x, other.y - fish.y);
			if (d < (fish.len + other.len) * 0.5) {
				const flee = Math.atan2(fish.y - other.y, fish.x - other.x);
				desired = fish.angle + wrapAngle(flee - fish.angle) * 0.7;
				pull = Math.max(pull, 0.035);
				const push = ((fish.len + other.len) * 0.5 - d) * 0.006 * k;
				fish.x += Math.cos(flee) * push;
				fish.y += Math.sin(flee) * push;
			}
		}

		// Regarder devant : si un texte barre la route, virer du côté choisi, sinon de l'autre.
		const ahead = fish.len * 0.95 + 30 * scale;
		// On sonde le cap réel autant que le cap voulu : un koï qui tourne en arc met du temps
		// à changer de direction, il doit donc voir l'obstacle avant d'y être.
		if (probe(head, fish.angle, ahead) || probe(head, desired, ahead)) {
			if (clock > fish.turnUntil) fish.turnSide = Math.random() < 0.5 ? -1 : 1;
			let found = false;
			for (let pass = 0; pass < 2 && !found; pass++) {
				const side = pass === 0 ? fish.turnSide : -fish.turnSide;
				for (let t = 0; t < AVOID_TURNS.length; t++) {
					const a = fish.angle + AVOID_TURNS[t] * side;
					if (!probe(head, a, ahead)) { desired = a; found = true; fish.turnSide = side; break; }
				}
			}
			if (!found) desired = fish.angle + Math.PI * fish.turnSide;
			fish.turnUntil = clock + 1.2;
			pull = Math.max(pull, 0.09);
			fish.dodge = true;
		} else {
			// Rien droit devant, mais un bloc tout près sur le côté : il s'en écarte doucement,
			// pour ne pas raser les coins.
			fish.dodge = false;
			const py = head.y + window.scrollY;
			const clear = fish.len * 0.5;
			let rx = 0;
			let ry = 0;
			for (let z = 0; z < zoneCount; z++) {
				const o = z * 4;
				const dx = head.x - clamp(head.x, zones[o], zones[o + 2]);
				const dy = py - clamp(py, zones[o + 1], zones[o + 3]);
				const d = Math.hypot(dx, dy);
				if (d > 0 && d < clear) {
					const w = 1 - d / clear;
					rx += (dx / d) * w;
					ry += (dy / d) * w;
				}
			}
			if ((rx || ry) && Math.cos(fish.angle) * rx + Math.sin(fish.angle) * ry < 0.2) {
				const strength = Math.min(1, Math.hypot(rx, ry));
				desired = fish.angle + wrapAngle(Math.atan2(ry, rx) - fish.angle) * strength * 0.8;
				pull = Math.max(pull, 0.05 + strength * 0.04);
				fish.dodge = strength > 0.4;
			}
		}

		// Sous un texte (la page a défilé) : il plonge, s'efface et file vers l'eau libre.
		const inside = zoneAt(fish.x, fish.y);
		if (inside >= 0) {
			const o = inside * 4;
			const py = fish.y + window.scrollY;
			const toLeft = fish.x - zones[o];
			const toRight = zones[o + 2] - fish.x;
			const toTop = py - zones[o + 1];
			const toBottom = zones[o + 3] - py;
			const nearest = Math.min(toLeft, toRight, toTop, toBottom);
			if (nearest === toLeft) desired = Math.PI;
			else if (nearest === toRight) desired = 0;
			else if (nearest === toTop) desired = -Math.PI / 2;
			else desired = Math.PI / 2;
			pull = 0.12;
			fish.boost = Math.max(fish.boost, 0.8);
		}
		fish.depth += ((inside >= 0 ? 1 : 0) - fish.depth) * Math.min(1, 0.08 * k);

		// Un koï vire en arc, jamais sur place : la vitesse de rotation est bornée par sa vitesse
		// d'avance (rayon de virage d'environ 0,4 corps, 0,25 quand il est pressé), et elle s'installe
		// progressivement, ce qui évite les à-coups quand la décision change.
		const glide = 0.8 + Math.sin(clock * 0.45 + fish.phase) * 0.2;
		const speed = fish.speed * glide * (1 + fish.boost);
		const maxTurn = speed / (fish.len * (fish.dodge ? 0.2 : pull >= 0.06 ? 0.25 : 0.42));
		const wanted = clamp(clamp(wrapAngle(desired - fish.angle), -1, 1) * pull, -maxTurn, maxTurn);
		fish.turn += (wanted - fish.turn) * Math.min(1, 0.1 * k);
		fish.angle += fish.turn * k;
		fish.boost = Math.max(0, fish.boost - 0.02 * k);
		fish.x += Math.cos(fish.angle) * speed * k;
		fish.y += Math.sin(fish.angle) * speed * k;
		fish.swim += (0.075 + speed * 0.06) * k;

		if (Math.random() < 0.0009 * k) rings.push({ x: fish.x, y: fish.y, born: clock, size: 18 * scale });

		// L'épine suit la tête, vertèbre par vertèbre, et chaque vertèbre ne peut plier que d'un
		// petit angle par rapport à la précédente : le corps se courbe en C, sans jamais se casser.
		const pts = fish.points;
		pts[0].x = fish.x;
		pts[0].y = fish.y;
		let back = fish.angle + Math.PI;
		for (let i = 1; i < pts.length; i++) {
			const prev = pts[i - 1];
			const point = pts[i];
			const a = back + clamp(wrapAngle(Math.atan2(point.y - prev.y, point.x - prev.x) - back), -MAX_BEND, MAX_BEND);
			point.x = prev.x + Math.cos(a) * fish.seg;
			point.y = prev.y + Math.sin(a) * fish.seg;
			back = a;
		}
	}

	// La nage : une onde qui part de la tête et grandit jusqu'à la queue, posée sur l'épine.
	// La tête bouge à peine, le pédoncule balaie ; la queue et les nageoires suivent cette onde.
	function undulate(fish) {
		const pts = fish.points;
		const body = fish.body;
		const n = pts.length;
		const amp = fish.len * (0.032 + Math.min(1, fish.boost) * 0.018);
		for (let i = 0; i < n; i++) {
			const t = i / (n - 1);
			const a = pts[i > 0 ? i - 1 : 0];
			const b = pts[i < n - 1 ? i + 1 : n - 1];
			const dir = Math.atan2(a.y - b.y, a.x - b.x);
			const off = Math.sin(fish.swim - t * WAVE) * amp * (0.1 + t * t * 0.9);
			body[i].x = pts[i].x - Math.sin(dir) * off;
			body[i].y = pts[i].y + Math.cos(dir) * off;
		}
	}

	/* Les koïs, d'après nature : vus de dessus, juste sous la surface.
	 * Un corps fuselé et modelé (flancs plus sombres, dos qui accroche la lumière), des plaques
	 * aux bords nets, un fin filet d'écailles, des nageoires translucides à rayons.
	 * Rien n'est créé dans la boucle à part quelques chemins : la silhouette vit dans des tableaux typés.
	 * La lumière vient d'en haut à gauche, comme sur l'eau. */
	let fade = 1; // visibilité du koï dessiné : il s'efface quand il plonge sous un texte
	const FLANKS = [[1.2, 0.12], [0.8, 0.12], [0.45, 0.14]];

	function outline(fish) {
		undulate(fish);
		const pts = fish.body;
		const s = fish.shape;
		const n = s.n;
		const max = fish.len * 0.135;
		s.max = max;
		for (let i = 0; i < n; i++) {
			const a = pts[i > 0 ? i - 1 : 0];
			const b = pts[i < n - 1 ? i + 1 : n - 1];
			const dir = Math.atan2(a.y - b.y, a.x - b.x);
			const w = bodyWidth(i / (n - 1), max);
			s.dirs[i] = dir;
			s.widths[i] = w;
			s.left[i * 2] = pts[i].x - Math.sin(dir) * w;
			s.left[i * 2 + 1] = pts[i].y + Math.cos(dir) * w;
			s.right[i * 2] = pts[i].x + Math.sin(dir) * w;
			s.right[i * 2 + 1] = pts[i].y - Math.cos(dir) * w;
		}
		s.forward = s.dirs[0];
		s.noseX = pts[0].x + Math.cos(s.forward) * s.widths[0] * 1.3;
		s.noseY = pts[0].y + Math.sin(s.forward) * s.widths[0] * 1.3;
		return s;
	}

	function tracePath(s, dx = 0, dy = 0) {
		const n = s.n;
		const L = s.left;
		const R = s.right;
		ctx.beginPath();
		ctx.moveTo(L[0] + dx, L[1] + dy);
		for (let i = 1; i < n - 1; i++) {
			ctx.quadraticCurveTo(L[i * 2] + dx, L[i * 2 + 1] + dy, (L[i * 2] + L[i * 2 + 2]) / 2 + dx, (L[i * 2 + 1] + L[i * 2 + 3]) / 2 + dy);
		}
		ctx.lineTo(L[(n - 1) * 2] + dx, L[(n - 1) * 2 + 1] + dy);
		ctx.lineTo(R[(n - 1) * 2] + dx, R[(n - 1) * 2 + 1] + dy);
		for (let i = n - 2; i > 0; i--) {
			ctx.quadraticCurveTo(R[i * 2] + dx, R[i * 2 + 1] + dy, (R[i * 2] + R[i * 2 - 2]) / 2 + dx, (R[i * 2 + 1] + R[i * 2 - 1]) / 2 + dy);
		}
		ctx.lineTo(R[0] + dx, R[1] + dy);
		ctx.quadraticCurveTo(s.noseX + dx, s.noseY + dy, L[0] + dx, L[1] + dy);
		ctx.closePath();
	}

	// Un point du corps donné en coordonnées du poisson (t le long, side sur la largeur) :
	// il suit la courbure, si bien que taches et écailles plient avec le koï au lieu de glisser dessus.
	let bx = 0;
	let by = 0;
	let bdir = 0;
	let bw = 0;
	function bodyPoint(fish, s, t, side) {
		const f = t * (s.n - 1);
		const i = clamp(Math.floor(f), 0, s.n - 2);
		const u = f - i;
		const a = fish.body[i];
		const b = fish.body[i + 1];
		bdir = s.dirs[i] + wrapAngle(s.dirs[i + 1] - s.dirs[i]) * u;
		bw = Math.max(0, lerp(s.widths[i], s.widths[i + 1], u));
		bx = lerp(a.x, b.x, u) - Math.sin(bdir) * bw * side;
		by = lerp(a.y, b.y, u) + Math.cos(bdir) * bw * side;
	}

	// Une ligne le long du dos, décalée vers la lumière (lean > 0) ou vers l'ombre (lean < 0).
	// Le décalage varie en douceur avec l'orientation du koï, sans jamais sauter d'un flanc à l'autre.
	function spineLine(fish, s, from, to, lean) {
		ctx.beginPath();
		for (let k = 0; k <= 16; k++) {
			const t = lerp(from, to, k / 16);
			bodyPoint(fish, s, t, 0);
			bodyPoint(fish, s, t, lean * (0.6 * Math.sin(bdir) - 0.8 * Math.cos(bdir)));
			if (k === 0) ctx.moveTo(bx, by);
			else ctx.lineTo(bx, by);
		}
	}

	// Dégradé d'une nageoire, de la base vers la pointe ; créé une fois par koï et par nageoire.
	function finGradient(fish, key, length) {
		if (!fish.gradients[key]) {
			const gradient = ctx.createLinearGradient(0, 0, length, 0);
			gradient.addColorStop(0, colours[fish.pattern.fin]);
			gradient.addColorStop(0.45, colours[fish.pattern.fin]);
			gradient.addColorStop(1, colours[fish.pattern.tip]);
			fish.gradients[key] = gradient;
		}
		return fish.gradients[key];
	}

	function finShape(length, spread) {
		ctx.beginPath();
		ctx.moveTo(0, -spread * 0.12);
		ctx.bezierCurveTo(length * 0.3, -spread * 0.95, length * 0.85, -spread * 1.05, length, -spread * 0.35);
		ctx.quadraticCurveTo(length * 1.08, spread * 0.25, length * 0.78, spread * 0.6);
		ctx.bezierCurveTo(length * 0.5, spread * 0.62, length * 0.2, spread * 0.4, 0, spread * 0.12);
		ctx.closePath();
	}

	// Nageoire en éventail : une membrane translucide où l'on voit l'eau, tendue sur de fins rayons.
	function finFan(fish, key, x, y, angle, mirror, length, spread, alpha, stripes) {
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(angle);
		ctx.scale(1, mirror);
		finShape(length, spread);
		ctx.globalAlpha = alpha * fade;
		ctx.fillStyle = finGradient(fish, key, length);
		ctx.fill();
		ctx.save();
		ctx.clip();
		ctx.lineCap = 'round';
		ctx.strokeStyle = colours[DEEP[fish.pattern.fin]];
		ctx.lineWidth = 0.6;
		ctx.globalAlpha = 0.4 * fade;
		ctx.beginPath();
		for (let k = 0; k < 11; k++) {
			const a = lerp(-0.62, 0.5, k / 10);
			ctx.moveTo(length * 0.04, 0);
			ctx.quadraticCurveTo(length * 0.5 * Math.cos(a), spread * Math.sin(a) * 0.9, length * Math.cos(a) * 1.02, spread * Math.sin(a) * 1.5);
		}
		ctx.stroke();
		if (stripes) {
			ctx.strokeStyle = colours.ink;
			ctx.lineWidth = 1.5;
			ctx.globalAlpha = 0.6 * fade;
			ctx.beginPath();
			for (const k of [3, 6]) {
				const a = lerp(-0.62, 0.5, k / 10);
				ctx.moveTo(length * 0.04, 0);
				ctx.quadraticCurveTo(length * 0.5 * Math.cos(a), spread * Math.sin(a) * 0.9, length * Math.cos(a) * 1.02, spread * Math.sin(a) * 1.5);
			}
			ctx.stroke();
		}
		ctx.restore();
		// Le bord de la membrane, plus clair
		finShape(length, spread);
		ctx.globalAlpha = 0.2 * fade;
		ctx.strokeStyle = colours.white;
		ctx.lineWidth = 0.8;
		ctx.stroke();
		ctx.restore();
	}

	// La queue : deux lobes fourchus, translucides, qui suivent l'onde de nage avec un temps de retard.
	function drawTail(fish) {
		const pts = fish.body;
		const n = pts.length;
		const tail = pts[n - 1];
		const dir = Math.atan2(tail.y - pts[n - 3].y, tail.x - pts[n - 3].x);
		const long = fish.pattern.long;
		const sway = Math.sin(fish.swim - WAVE - 1.1) * (long ? 0.3 : 0.22);
		const curl = Math.sin(fish.swim - WAVE - 1.9) * (long ? 0.35 : 0.2);
		const L = fish.len * (long ? 0.5 : 0.28);
		const S = fish.len * (long ? 0.2 : 0.13);
		ctx.save();
		ctx.translate(tail.x - Math.cos(dir) * fish.seg * 0.6, tail.y - Math.sin(dir) * fish.seg * 0.6);
		ctx.rotate(dir + sway);
		ctx.beginPath();
		ctx.moveTo(0, -S * 0.2);
		ctx.bezierCurveTo(L * 0.4, -S * 0.45, L * 0.78, -S * (1.15 + curl), L * (1.02 + curl * 0.1), -S * (1.05 + curl));
		ctx.quadraticCurveTo(L * 0.62, -S * 0.2, L * 0.66, 0);
		ctx.quadraticCurveTo(L * 0.62, S * 0.2, L * (1.02 - curl * 0.1), S * (1.05 - curl));
		ctx.bezierCurveTo(L * 0.78, S * (1.15 - curl), L * 0.4, S * 0.45, 0, S * 0.2);
		ctx.closePath();
		ctx.globalAlpha = (long ? 0.62 : 0.55) * fade;
		ctx.fillStyle = finGradient(fish, 'tail', L);
		ctx.fill();
		ctx.save();
		ctx.clip();
		ctx.strokeStyle = colours[DEEP[fish.pattern.fin]];
		ctx.lineWidth = 0.6;
		ctx.globalAlpha = 0.38 * fade;
		ctx.beginPath();
		for (let k = 0; k < 15; k++) {
			const a = lerp(-1, 1, k / 14);
			ctx.moveTo(0, a * S * 0.15);
			ctx.quadraticCurveTo(L * 0.5, a * S * 0.55, L * 1.05, a * S * (1.1 + (a < 0 ? curl : -curl)));
		}
		ctx.stroke();
		ctx.restore();
		ctx.restore();
	}

	// Plaque de couleur : un contour net, à peine ondulé (le « kiwa » des éleveurs).
	function blobPath(fish, s, item, edge) {
		const steps = edge.length;
		const total = steps * 2;
		ctx.beginPath();
		for (let k = 0; k <= total; k++) {
			const a = (k / total) * TAU;
			const r = (edge[(k >> 1) % steps] + edge[((k + 1) >> 1) % steps]) / 2;
			bodyPoint(fish, s, item.t + Math.cos(a) * item.along * r, item.side + Math.sin(a) * item.across * r);
			if (k === 0) ctx.moveTo(bx, by);
			else ctx.lineTo(bx, by);
		}
		ctx.closePath();
	}

	// Le filet d'écailles : un liseré sombre au bord libre de chaque écaille (tourné vers la queue)
	// et un fil de lumière juste devant, ce qui donne le relief. Un chemin par couleur, tracé d'un coup.
	const scaleKeys = ['base', ...SPOT_COLOURS];
	function drawScales(fish, s) {
		const cells = fish.cells;
		const metal = fish.pattern.metallic;
		const rx = fish.len * 0.026;
		const edges = scaleKeys.map(() => new Path2D());
		const shine = new Path2D();
		const a0 = Math.PI - 1.2;
		const a1 = Math.PI + 1.2;
		for (let k = 0; k < fish.cellCount; k++) {
			const o = k * 3;
			bodyPoint(fish, s, cells[o], cells[o + 1]);
			const ry = Math.max(1.2, bw * 0.17);
			const cos = Math.cos(bdir);
			const sin = Math.sin(bdir);
			const ex = Math.cos(a0) * rx;
			const ey = Math.sin(a0) * ry;
			const path = edges[cells[o + 2] + 1];
			path.moveTo(bx + ex * cos - ey * sin, by + ex * sin + ey * cos);
			path.ellipse(bx, by, rx, ry, bdir, a0, a1);
			const fx = bx + cos * rx * 0.35;
			const fy = by + sin * rx * 0.35;
			shine.moveTo(fx + ex * cos - ey * sin, fy + ex * sin + ey * cos);
			shine.ellipse(fx, fy, rx, ry, bdir, a0, a1);
		}
		ctx.lineWidth = 0.8;
		ctx.globalCompositeOperation = 'multiply';
		for (let c = 0; c < scaleKeys.length; c++) {
			const key = c === 0 ? fish.pattern.base : scaleKeys[c];
			ctx.strokeStyle = colours[DEEP[key]];
			ctx.globalAlpha = (key === 'white' ? 0.3 : 0.4) * (metal && c === 0 ? 0.55 : 1) * fade;
			ctx.stroke(edges[c]);
		}
		ctx.globalCompositeOperation = 'source-over';
		ctx.strokeStyle = colours.white;
		ctx.lineWidth = 0.7;
		ctx.globalAlpha = (metal ? 0.4 : 0.14) * fade;
		ctx.stroke(shine);
	}

	function drawKoi(fish) {
		const s = outline(fish);
		const pts = fish.body;
		const n = s.n;
		const pattern = fish.pattern;
		const base = colours[pattern.base];
		const deep = colours[DEEP[pattern.base]];
		const long = pattern.long;
		const paddle = Math.sin(fish.swim * 0.45) * 0.3;
		fade = 1 - fish.depth * 0.82;

		// Ombre floue sur le fond du bassin : dessinée hors champ, seule l'ombre retombe à l'écran.
		const away = 10000;
		ctx.save();
		ctx.globalAlpha = fade;
		ctx.shadowColor = colours.shadow;
		ctx.shadowBlur = fish.len * 0.09 * ratio;
		ctx.shadowOffsetX = (away + fish.len * 0.1) * ratio;
		ctx.shadowOffsetY = fish.len * 0.16 * ratio;
		tracePath(s, -away, 0);
		ctx.fillStyle = colours.shadow;
		ctx.fill();
		ctx.restore();

		// Nageoires pelviennes, pectorales et queue, sous le corps
		const pel = Math.round((n - 1) * 0.56);
		for (let side = -1; side <= 1; side += 2) {
			const w = s.widths[pel] * 0.75;
			const d = s.dirs[pel];
			finFan(fish, 'pel', pts[pel].x - Math.sin(d) * w * side, pts[pel].y + Math.cos(d) * w * side, d + Math.PI - side * 0.75, side, fish.len * (long ? 0.17 : 0.11), fish.len * 0.04, 0.45, false);
		}
		const pec = Math.round((n - 1) * 0.2);
		for (let side = -1; side <= 1; side += 2) {
			const w = s.widths[pec] * 0.82;
			const d = s.dirs[pec];
			finFan(fish, 'pec', pts[pec].x - Math.sin(d) * w * side, pts[pec].y + Math.cos(d) * w * side, d + Math.PI - side * (0.95 + paddle), side, fish.len * (long ? 0.32 : 0.2), fish.len * (long ? 0.12 : 0.085), 0.5, pattern.stripes);
		}
		drawTail(fish);

		// Le corps, puis tout ce qui est peint dessus, découpé à sa silhouette
		ctx.save();
		tracePath(s);
		ctx.globalAlpha = fade;
		ctx.fillStyle = base;
		ctx.fill();
		ctx.clip();

		for (let k = 0; k < pattern.spots.length; k++) {
			const item = pattern.spots[k];
			blobPath(fish, s, item, fish.edges[k]);
			ctx.globalAlpha = 0.97 * fade;
			ctx.fillStyle = colours[item.colour];
			ctx.fill();
		}
		drawScales(fish, s);

		// Le modelé : un corps rond, plus sombre vers les flancs, plus encore du côté de l'ombre
		ctx.globalCompositeOperation = 'multiply';
		ctx.strokeStyle = deep;
		ctx.lineJoin = 'round';
		for (const [w, a] of FLANKS) {
			ctx.globalAlpha = a * fade;
			ctx.lineWidth = s.max * w;
			tracePath(s);
			ctx.stroke();
		}
		ctx.lineCap = 'round';
		ctx.globalAlpha = 0.16 * fade;
		ctx.lineWidth = s.max * 0.9;
		spineLine(fish, s, 0.02, 0.95, -0.95);
		ctx.stroke();
		ctx.globalCompositeOperation = 'source-over';

		// Le dos accroche la lumière, puis un reflet mouillé, plus fin, côté soleil
		ctx.strokeStyle = colours.white;
		ctx.globalAlpha = 0.1 * fade;
		ctx.lineWidth = s.max * 0.9;
		spineLine(fish, s, 0.06, 0.72, 0.2);
		ctx.stroke();
		ctx.globalAlpha = 0.12 * fade;
		ctx.lineWidth = s.max * 0.45;
		spineLine(fish, s, 0.06, 0.66, 0.3);
		ctx.stroke();
		ctx.globalAlpha = pattern.sheen * fade;
		ctx.lineWidth = Math.max(1, s.max * 0.1);
		spineLine(fish, s, 0.1, 0.52, 0.42);
		ctx.stroke();
		ctx.restore();

		// Nageoire dorsale : dressée, on la voit presque de profil, couchée du côté où le corps plie
		const lean = Math.sin(fish.swim - 1.2) * 0.35;
		ctx.save();
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.globalAlpha = 0.24 * fade;
		ctx.strokeStyle = colours[pattern.fin];
		ctx.lineWidth = s.max * 0.3;
		ctx.beginPath();
		for (let k = 0; k <= 10; k++) {
			bodyPoint(fish, s, lerp(0.34, 0.7, k / 10), lean * (0.4 + k * 0.03));
			if (k === 0) ctx.moveTo(bx, by);
			else ctx.lineTo(bx, by);
		}
		ctx.stroke();
		ctx.globalAlpha = 0.45 * fade;
		ctx.strokeStyle = colours[DEEP[pattern.fin]];
		ctx.lineWidth = Math.max(1, s.max * 0.07);
		ctx.beginPath();
		for (let k = 0; k <= 10; k++) {
			bodyPoint(fish, s, lerp(0.34, 0.7, k / 10), lean * 0.25);
			if (k === 0) ctx.moveTo(bx, by);
			else ctx.lineTo(bx, by);
		}
		ctx.stroke();
		ctx.restore();

		// La tête : opercules, narines, barbillons, puis les yeux posés sur les côtés
		const f = s.forward;
		const w0 = s.widths[0];
		ctx.save();
		ctx.globalCompositeOperation = 'multiply';
		ctx.strokeStyle = deep;
		ctx.fillStyle = deep;
		ctx.lineCap = 'round';
		ctx.lineWidth = 1;
		ctx.globalAlpha = 0.3 * fade;
		for (let side = -1; side <= 1; side += 2) {
			ctx.beginPath();
			bodyPoint(fish, s, 0.21, side * 0.94);
			ctx.moveTo(bx, by);
			bodyPoint(fish, s, 0.175, side * 0.55);
			const cx = bx;
			const cy = by;
			bodyPoint(fish, s, 0.15, side * 0.16);
			ctx.quadraticCurveTo(cx, cy, bx, by);
			ctx.stroke();
		}
		ctx.globalAlpha = 0.5 * fade;
		for (let side = -1; side <= 1; side += 2) {
			bodyPoint(fish, s, 0.025, side * 0.36);
			ctx.beginPath();
			ctx.arc(bx, by, Math.max(0.7, fish.len * 0.005), 0, TAU);
			ctx.fill();
		}
		ctx.globalAlpha = 0.5 * fade;
		ctx.lineWidth = 0.9;
		for (let side = -1; side <= 1; side += 2) {
			const sx = s.noseX - Math.cos(f) * w0 * 0.3 - Math.sin(f) * w0 * 0.3 * side;
			const sy = s.noseY - Math.sin(f) * w0 * 0.3 + Math.cos(f) * w0 * 0.3 * side;
			const out = f + side * 0.8;
			ctx.beginPath();
			ctx.moveTo(sx, sy);
			ctx.quadraticCurveTo(sx + Math.cos(f + side * 0.3) * w0 * 0.25, sy + Math.sin(f + side * 0.3) * w0 * 0.25, sx + Math.cos(out) * w0 * 0.34, sy + Math.sin(out) * w0 * 0.34);
			ctx.stroke();
		}
		ctx.restore();

		ctx.save();
		const r = Math.max(1.3, fish.len * 0.011);
		for (let side = -1; side <= 1; side += 2) {
			bodyPoint(fish, s, 0.085, side * 0.86);
			ctx.globalAlpha = 0.8 * fade;
			ctx.fillStyle = colours.gold;
			ctx.beginPath();
			ctx.ellipse(bx, by, r * 1.35, r * 1.1, bdir, 0, TAU);
			ctx.fill();
			ctx.globalAlpha = fade;
			ctx.fillStyle = colours.ink;
			ctx.beginPath();
			ctx.ellipse(bx, by, r, r * 0.85, bdir, 0, TAU);
			ctx.fill();
			ctx.globalAlpha = 0.75 * fade;
			ctx.fillStyle = colours.white;
			ctx.beginPath();
			ctx.arc(bx - r * 0.3, by - r * 0.35, r * 0.3, 0, TAU);
			ctx.fill();
		}
		ctx.restore();
		fade = 1;
	}

	/* Nénuphars, d'après nature. Chaque feuille, chaque fleur et chaque bouton est peint une seule fois
	 * dans sa propre image (avec tout son détail), puis simplement recopié à chaque image de l'animation. */

	// Une tache douce sans dégradé transparent : l'ombre floue d'un disque dessiné hors champ.
	function softDot(g, px, x, y, radius, colour, alpha) {
		g.save();
		g.globalAlpha = alpha;
		g.shadowColor = colour;
		g.shadowBlur = radius * px;
		g.shadowOffsetX = 10000 * px;
		g.fillStyle = colour;
		g.beginPath();
		g.arc(x - 10000, y, radius * 0.55, 0, TAU);
		g.fill();
		g.restore();
	}

	function makeSprite(extent, paint) {
		const px = ratio;
		const size = Math.max(2, Math.ceil(extent * 2 * px));
		const sprite = document.createElement('canvas');
		sprite.width = sprite.height = size;
		const g = sprite.getContext('2d');
		g.translate(size / 2, size / 2);
		g.scale(px, px);
		paint(g, px);
		return sprite;
	}

	// La forme d'une feuille : presque ronde, une fente fine jusqu'au centre (l'encoche est à l'angle 0),
	// un bord légèrement ondulé, parfois un morceau de bord relevé qui laisse voir le revers.
	function padGeometry(r, seed) {
		const rand = seeded(seed);
		const notch = lerp(0.08, 0.15, rand());
		const lobes = Array.from({ length: 5 }, () => [rand() * TAU, lerp(0.005, 0.018, rand()), Math.floor(lerp(2, 8, rand()))]);
		const curlAt = rand() < 0.55 ? lerp(1.2, TAU - 1.2, rand()) : -10;
		const curlWidth = lerp(0.45, 1, rand());
		const radius = (a, curled) => {
			let f = 1;
			for (const [phase, amp, freq] of lobes) f += Math.sin(a * freq + phase) * amp;
			if (curled) {
				const d = wrapAngle(a - curlAt) / curlWidth;
				if (Math.abs(d) < 1) f -= 0.035 * Math.cos((d * Math.PI) / 2) ** 2;
			}
			return f;
		};
		const trace = (g, curled, grow = 1) => {
			g.beginPath();
			g.moveTo(r * 0.04, 0);
			const steps = 120;
			for (let k = 0; k <= steps; k++) {
				const a = notch + (k / steps) * (TAU - 2 * notch);
				const rr = r * radius(a, curled) * grow;
				g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
			}
			g.closePath();
		};
		return { rand, notch, trace };
	}

	function paintPadShadow(g, px, r, seed) {
		const { trace } = padGeometry(r, seed);
		g.save();
		g.shadowColor = colours.shadow;
		g.shadowBlur = r * 0.1 * px;
		g.shadowOffsetX = 10000 * px;
		g.translate(-10000, 0);
		trace(g, false);
		g.fillStyle = colours.shadow;
		g.fill();
		g.restore();
	}

	function paintPad(g, px, r, seed) {
		const { rand, notch, trace } = padGeometry(r, seed);

		// La ligne d'eau : un fin ménisque sombre tout autour de la feuille
		g.save();
		g.globalAlpha = 0.4;
		g.shadowColor = colours.leafDeep;
		g.shadowBlur = 3 * px;
		g.fillStyle = colours.leafDeep;
		trace(g, false, 1.012);
		g.fill();
		g.restore();

		// Le revers bordeaux, qu'on ne voit que là où le bord se relève
		trace(g, false);
		g.fillStyle = colours.leafUnder;
		g.fill();

		// La face : cireuse, plus claire au centre
		g.save();
		trace(g, true);
		const face = g.createRadialGradient(-r * 0.12, -r * 0.1, r * 0.05, 0, 0, r * 1.02);
		face.addColorStop(0, colours.leafLight);
		face.addColorStop(0.6, colours.leaf);
		face.addColorStop(0.9, colours.leaf);
		face.addColorStop(1, colours.leafDeep);
		g.fillStyle = face;
		g.fill();
		g.clip();

		// Marbrures : des zones plus sombres, plus claires, un peu de rouille vers le bord
		for (let i = 0; i < 24; i++) {
			const a = rand() * TAU;
			const d = Math.sqrt(rand()) * r * 0.95;
			const tone = rand();
			const colour = tone < 0.5 ? colours.leafDeep : tone < 0.82 ? colours.leafLight : d > r * 0.55 ? colours.leafUnder : colours.leafOld;
			softDot(g, px, Math.cos(a) * d, Math.sin(a) * d, r * lerp(0.1, 0.32, rand()), colour, lerp(0.18, 0.38, rand()));
		}

		// Nervures en relief : un fil clair et, juste à côté, un fil sombre ; elles fourchent vers le bord
		const count = Math.round(lerp(18, 24, rand()));
		const veins = Array.from({ length: count }, (_, i) => ({
			a: notch + 0.14 + ((i + 0.5) / count) * (TAU - 2 * notch - 0.28),
			bend: 0.1 + lerp(-0.05, 0.05, rand()),
			fork: lerp(0.5, 0.72, rand()),
			spread: lerp(0.05, 0.1, rand()),
		}));
		const vein = (path, off) => {
			for (const v of veins) {
				const ox = -Math.sin(v.a) * off;
				const oy = Math.cos(v.a) * off;
				const at = (d, a) => [Math.cos(a) * d + ox, Math.sin(a) * d + oy];
				const end = at(r * v.fork, v.a + v.bend);
				path.moveTo(...at(r * 0.03, v.a));
				path.quadraticCurveTo(...at(r * v.fork * 0.55, v.a + v.bend * 0.5), ...end);
				for (const side of [-1, 1]) {
					path.moveTo(...end);
					path.quadraticCurveTo(...at(r * (v.fork + 0.14), v.a + v.bend + side * v.spread * 0.4), ...at(r * 0.93, v.a + v.bend + side * v.spread));
				}
			}
		};
		const light = new Path2D();
		const dark = new Path2D();
		vein(light, -0.5);
		vein(dark, 0.6);
		g.lineCap = 'round';
		g.lineWidth = Math.max(0.5, r * 0.007);
		g.globalAlpha = 0.2;
		g.strokeStyle = colours.leafDeep;
		g.stroke(dark);
		g.globalAlpha = 0.26;
		g.strokeStyle = colours.leafLight;
		g.stroke(light);

		// Le point d'attache de la tige, au centre
		g.globalAlpha = 0.5;
		g.fillStyle = colours.leafDeep;
		g.beginPath();
		g.arc(0, 0, r * 0.03, 0, TAU);
		g.fill();

		// Quelques marques du temps : taches brunes, une morsure au bord
		const marks = Math.floor(rand() * 3);
		for (let i = 0; i < marks; i++) {
			const a = notch + rand() * (TAU - 2 * notch);
			const d = lerp(0.3, 0.85, rand()) * r;
			const x = Math.cos(a) * d;
			const y = Math.sin(a) * d;
			const size = r * lerp(0.03, 0.06, rand());
			softDot(g, px, x, y, size * 2.2, colours.leafOld, 0.55);
			g.globalAlpha = 0.45;
			g.fillStyle = colours.leafUnder;
			g.beginPath();
			g.arc(x, y, size * 0.6, 0, TAU);
			g.fill();
		}

		// L'éclat cireux : le ciel qui se reflète, large et doux, côté lumière
		g.globalCompositeOperation = 'screen';
		softDot(g, px, -r * 0.32, -r * 0.38, r * 0.7, colours.white, 0.2);
		softDot(g, px, -r * 0.42, -r * 0.5, r * 0.22, colours.white, 0.22);
		g.globalCompositeOperation = 'source-over';

		// Des gouttes d'eau perlées sur la cire
		const drops = 1 + Math.floor(rand() * 4);
		for (let i = 0; i < drops; i++) {
			const a = notch + 0.3 + rand() * (TAU - 2 * notch - 0.6);
			const d = lerp(0.2, 0.75, rand()) * r;
			const x = Math.cos(a) * d;
			const y = Math.sin(a) * d;
			const size = r * lerp(0.022, 0.045, rand());
			g.globalAlpha = 0.35;
			g.fillStyle = colours.leafDeep;
			g.beginPath();
			g.arc(x + size * 0.35, y + size * 0.45, size, 0, TAU);
			g.fill();
			g.globalAlpha = 0.45;
			g.fillStyle = colours.leafLight;
			g.beginPath();
			g.arc(x, y, size, 0, TAU);
			g.fill();
			g.globalAlpha = 0.9;
			g.fillStyle = colours.white;
			g.beginPath();
			g.arc(x - size * 0.38, y - size * 0.4, size * 0.28, 0, TAU);
			g.fill();
		}
		g.restore();

		// Le bord : un trait sombre, et le liseré rouge des feuilles qui vieillissent
		g.save();
		trace(g, true);
		g.lineWidth = 1;
		g.globalAlpha = 0.55;
		g.strokeStyle = colours.leafDeep;
		g.stroke();
		if (rand() < 0.5) {
			g.lineWidth = Math.max(1, r * 0.025);
			g.globalAlpha = 0.35;
			g.strokeStyle = colours.leafUnder;
			g.stroke();
		}
		g.restore();

		// Une morsure au bord, comme mangée par un poisson
		if (rand() < 0.35) {
			const a = notch + 0.5 + rand() * (TAU - 2 * notch - 1);
			g.save();
			g.globalCompositeOperation = 'destination-out';
			g.beginPath();
			g.arc(Math.cos(a) * r * 1.0, Math.sin(a) * r * 1.0, r * lerp(0.05, 0.09, rand()), 0, TAU);
			g.fill();
			g.restore();
		}
	}

	// Pétale lancéolé, pointé vers le haut (-y), la base au centre de la fleur
	function petalShape(g, length, breadth) {
		g.beginPath();
		g.moveTo(0, 0);
		g.bezierCurveTo(breadth * 1.1, -length * 0.25, breadth * 0.8, -length * 0.8, 0, -length);
		g.bezierCurveTo(-breadth * 0.8, -length * 0.8, -breadth * 1.1, -length * 0.25, 0, 0);
		g.closePath();
	}

	// La fleur de nymphéa vue de dessus : sépales verts dessous, quatre couronnes de pétales
	// du blanc au rose, chacune posant une ombre douce sur la précédente, et le cœur d'étamines dorées.
	function paintLotus(g, px, size, seed) {
		const rand = seeded(seed + 7);
		g.save();
		g.shadowColor = colours.shadow;
		g.shadowBlur = size * 0.14 * px;
		g.shadowOffsetX = (10000 + size * 0.08) * px;
		g.shadowOffsetY = size * 0.12 * px;
		g.fillStyle = colours.shadow;
		g.beginPath();
		g.arc(-10000, 0, size * 0.8, 0, TAU);
		g.fill();
		g.restore();

		for (let i = 0; i < 4; i++) {
			g.save();
			g.rotate(0.4 + (i * TAU) / 4);
			petalShape(g, size * 0.92, size * 0.24);
			const sepal = g.createLinearGradient(0, 0, 0, -size * 0.92);
			sepal.addColorStop(0, colours.leafDeep);
			sepal.addColorStop(1, colours.leaf);
			g.fillStyle = sepal;
			g.fill();
			g.restore();
		}

		const layers = [
			{ n: 9, len: 1, breadth: 0.27, turn: 0, tip: colours.lotusDeep },
			{ n: 9, len: 0.84, breadth: 0.27, turn: Math.PI / 9, tip: colours.lotusDeep },
			{ n: 8, len: 0.66, breadth: 0.25, turn: 0.2, tip: colours.lotus },
			{ n: 6, len: 0.46, breadth: 0.22, turn: 0.5, tip: colours.lotus },
		];
		for (const layer of layers) {
			for (let i = 0; i < layer.n; i++) {
				const length = size * layer.len * lerp(0.94, 1.06, rand());
				const breadth = length * layer.breadth;
				g.save();
				g.rotate(layer.turn + (i * TAU) / layer.n + (rand() - 0.5) * 0.12);
				g.save();
				g.shadowColor = colours.shadow;
				g.shadowBlur = size * 0.05 * px;
				petalShape(g, length, breadth);
				const gradient = g.createLinearGradient(0, 0, 0, -length);
				gradient.addColorStop(0, colours.white);
				gradient.addColorStop(0.45, colours.petal);
				gradient.addColorStop(1, layer.tip);
				g.fillStyle = gradient;
				g.fill();
				g.restore();
				// Le pétale est creusé : un côté passe dans l'ombre, de fines nervures, une arête claire
				g.save();
				petalShape(g, length, breadth);
				g.clip();
				g.globalCompositeOperation = 'multiply';
				g.globalAlpha = 0.2;
				g.fillStyle = colours.lotusDeep;
				g.beginPath();
				g.ellipse(breadth * 0.6, -length * 0.5, breadth * 0.6, length * 0.55, 0, 0, TAU);
				g.fill();
				g.globalAlpha = 0.2;
				g.strokeStyle = colours.lotusDeep;
				g.lineWidth = 0.5;
				g.beginPath();
				for (const k of [-0.45, 0.45]) {
					g.moveTo(0, -length * 0.08);
					g.quadraticCurveTo(breadth * k, -length * 0.5, breadth * k * 0.3, -length * 0.92);
				}
				g.stroke();
				g.restore();
				g.globalAlpha = 0.5;
				g.strokeStyle = colours.white;
				g.lineWidth = 0.7;
				g.beginPath();
				g.moveTo(0, -length * 0.1);
				g.lineTo(0, -length * 0.9);
				g.stroke();
				g.restore();
			}
		}

		// Le cœur : deux couronnes d'étamines dorées aux pointes orangées, et le stigmate au centre
		g.save();
		g.lineCap = 'round';
		for (const [count, from, to] of [[44, 0.07, 0.22], [26, 0.05, 0.15]]) {
			for (let i = 0; i < count; i++) {
				const a = (i / count) * TAU + rand() * 0.1;
				const end = size * lerp(to * 0.85, to, rand());
				g.strokeStyle = colours.lotusHeart;
				g.lineWidth = Math.max(0.7, size * 0.018);
				g.beginPath();
				g.moveTo(Math.cos(a) * size * from, Math.sin(a) * size * from);
				g.lineTo(Math.cos(a) * end, Math.sin(a) * end);
				g.stroke();
				g.fillStyle = colours.food;
				g.beginPath();
				g.arc(Math.cos(a) * end, Math.sin(a) * end, Math.max(0.6, size * 0.014), 0, TAU);
				g.fill();
			}
		}
		const heart = g.createRadialGradient(-size * 0.02, -size * 0.02, 0, 0, 0, size * 0.075);
		heart.addColorStop(0, colours.lotusHeart);
		heart.addColorStop(1, colours.food);
		g.fillStyle = heart;
		g.beginPath();
		g.arc(0, 0, size * 0.075, 0, TAU);
		g.fill();
		g.restore();
	}

	// Un bouton fermé, vu d'en haut : quatre sépales verts qui se rejoignent à la pointe,
	// un peu de rose qui pointe entre eux, un éclat de lumière.
	function paintBud(g, px, size) {
		const r = size * 0.42;
		g.save();
		g.shadowColor = colours.shadow;
		g.shadowBlur = r * 0.3 * px;
		g.shadowOffsetX = (10000 + r * 0.25) * px;
		g.shadowOffsetY = r * 0.35 * px;
		g.fillStyle = colours.shadow;
		g.beginPath();
		g.arc(-10000, 0, r, 0, TAU);
		g.fill();
		g.restore();

		const body = g.createRadialGradient(-r * 0.2, -r * 0.2, 0, 0, 0, r);
		body.addColorStop(0, colours.leafLight);
		body.addColorStop(0.6, colours.leaf);
		body.addColorStop(1, colours.leafDeep);
		g.fillStyle = body;
		g.beginPath();
		g.arc(0, 0, r, 0, TAU);
		g.fill();
		g.save();
		g.globalAlpha = 0.35;
		g.lineWidth = r * 0.12;
		g.strokeStyle = colours.leafUnder;
		g.beginPath();
		g.arc(0, 0, r * 0.94, 0, TAU);
		g.stroke();
		g.restore();
		for (let i = 0; i < 4; i++) {
			const a = 0.3 + (i * TAU) / 4;
			g.save();
			g.rotate(a);
			g.globalAlpha = 0.9;
			petalShape(g, r * 0.6, r * 0.07);
			g.fillStyle = colours.lotusDeep;
			g.fill();
			g.globalAlpha = 0.6;
			g.strokeStyle = colours.leafDeep;
			g.lineWidth = 1;
			g.beginPath();
			g.moveTo(0, 0);
			g.quadraticCurveTo(r * 0.12, -r * 0.55, 0, -r);
			g.stroke();
			g.restore();
		}
		g.globalCompositeOperation = 'screen';
		softDot(g, px, -r * 0.35, -r * 0.38, r * 0.4, colours.white, 0.3);
		g.globalCompositeOperation = 'source-over';
	}

	// La grenouille verte des mares, vue de dessus, assise sur la feuille, tête vers le haut (-y).
	// Peau humide vert olive tachée de brun, deux bourrelets dorés le long du dos, une ligne claire
	// au milieu, pattes arrière repliées en Z et rayées, yeux saillants à iris doré et pupille horizontale.
	// Tout est en unités de s (la taille de la grenouille).
	function paintFrog(g, px, s) {
		const rand = seeded(909);
		const stroke = (points, width, colour, alpha) => {
			g.globalAlpha = alpha;
			g.strokeStyle = colour;
			g.lineWidth = width * s;
			g.beginPath();
			g.moveTo(points[0][0] * s, points[0][1] * s);
			for (let i = 1; i < points.length; i++) g.lineTo(points[i][0] * s, points[i][1] * s);
			g.stroke();
		};
		// Un segment de patte effilé (plus épais à la base), modelé : peau, bord dans l'ombre, fil de lumière
		const limb = (a, b, w1, w2, side) => {
			const ax = a[0] * side * s;
			const ay = a[1] * s;
			const ex = b[0] * side * s;
			const ey = b[1] * s;
			const l = Math.hypot(ex - ax, ey - ay);
			const nx = -(ey - ay) / l;
			const ny = (ex - ax) / l;
			const h1 = (w1 * s) / 2;
			const h2 = (w2 * s) / 2;
			const path = new Path2D();
			path.moveTo(ax + nx * h1, ay + ny * h1);
			path.lineTo(ex + nx * h2, ey + ny * h2);
			path.arc(ex, ey, h2, Math.atan2(ny, nx), Math.atan2(ny, nx) + Math.PI, true);
			path.lineTo(ax - nx * h1, ay - ny * h1);
			path.arc(ax, ay, h1, Math.atan2(-ny, -nx), Math.atan2(-ny, -nx) + Math.PI, true);
			path.closePath();
			g.globalAlpha = 1;
			g.fillStyle = colours.frogSkin;
			g.fill(path);
			g.save();
			g.clip(path);
			g.globalAlpha = 0.4;
			g.strokeStyle = colours.frogDark;
			g.lineWidth = Math.max(h1, h2) * 0.9;
			g.stroke(path);
			g.restore();
			g.globalAlpha = 0.22;
			g.strokeStyle = colours.white;
			g.lineWidth = Math.max(0.6, h2 * 0.35);
			g.beginPath();
			g.moveTo(ax - nx * h1 * 0.3 * side, ay - ny * h1 * 0.3 * side);
			g.lineTo(ex - nx * h2 * 0.3 * side, ey - ny * h2 * 0.3 * side);
			g.stroke();
		};

		// L'ombre portée sur la feuille
		g.save();
		g.shadowColor = colours.shadow;
		g.shadowBlur = s * 0.25 * px;
		g.shadowOffsetX = (10000 + s * 0.12) * px;
		g.shadowOffsetY = s * 0.18 * px;
		g.fillStyle = colours.shadow;
		g.beginPath();
		g.ellipse(-10000, 0.1 * s, 0.75 * s, 1 * s, 0, 0, TAU);
		g.fill();
		g.restore();

		g.save();
		g.lineCap = 'round';
		g.lineJoin = 'round';
		for (const side of [-1, 1]) {
			const m = (points) => points.map(([x, y]) => [x * side, y]);
			// Patte arrière : la cuisse part vers l'avant, le tibia revient, le pied file vers l'arrière
			const hip = [0.32, 0.48];
			const knee = [0.8, 0.02];
			const ankle = [0.6, 0.78];
			limb(hip, knee, 0.3, 0.17, side);
			limb(knee, ankle, 0.16, 0.09, side);
			// Les bandes sombres en travers de la patte
			for (const [from, to, k] of [[hip, knee, 0.35], [hip, knee, 0.68], [knee, ankle, 0.3], [knee, ankle, 0.65]]) {
				const x = from[0] + (to[0] - from[0]) * k;
				const y = from[1] + (to[1] - from[1]) * k;
				const dx = to[0] - from[0];
				const dy = to[1] - from[1];
				const l = Math.hypot(dx, dy);
				const w = from === hip ? 0.11 : 0.075;
				stroke(m([[x - (dy / l) * w, y + (dx / l) * w], [x + (dy / l) * w, y - (dx / l) * w]]), 0.045, colours.frogDark, 0.55);
			}
			// Le pied palmé : cinq longs doigts et la palmure entre eux
			const toes = [[0.62, 1.32], [0.78, 1.34], [0.93, 1.25], [1.04, 1.1], [1.08, 0.95]];
			g.globalAlpha = 0.55;
			g.fillStyle = colours.frogSkin;
			g.beginPath();
			g.moveTo(ankle[0] * side * s, ankle[1] * s);
			for (const [x, y] of toes) g.lineTo(x * side * s * 0.97, y * s * 0.97);
			g.closePath();
			g.fill();
			for (const toe of toes) {
				stroke(m([ankle, [(ankle[0] + toe[0]) / 2 + 0.03, (ankle[1] + toe[1]) / 2], toe]), 0.05, colours.frogSkin, 1);
				g.globalAlpha = 1;
				g.fillStyle = colours.frogSkin;
				g.beginPath();
				g.arc(toe[0] * side * s, toe[1] * s, 0.035 * s, 0, TAU);
				g.fill();
			}
			// Patte avant, courte, les doigts écartés devant l'épaule
			const shoulder = [0.32, -0.2];
			const elbow = [0.52, -0.1];
			const wrist = [0.5, -0.36];
			limb(shoulder, elbow, 0.13, 0.08, side);
			limb(elbow, wrist, 0.08, 0.06, side);
			for (const finger of [[0.42, -0.5], [0.52, -0.54], [0.61, -0.49], [0.64, -0.4]]) {
				stroke(m([wrist, finger]), 0.04, colours.frogSkin, 1);
			}
		}
		g.restore();

		// Le corps : museau arrondi, tête large, dos qui s'élargit vers les hanches
		const body = new Path2D();
		body.moveTo(0, -1.0 * s);
		body.bezierCurveTo(0.12 * s, -1.0 * s, 0.32 * s, -0.78 * s, 0.4 * s, -0.5 * s);
		body.bezierCurveTo(0.44 * s, -0.32 * s, 0.4 * s, -0.18 * s, 0.43 * s, 0.0 * s);
		body.bezierCurveTo(0.5 * s, 0.25 * s, 0.48 * s, 0.6 * s, 0.26 * s, 0.74 * s);
		body.bezierCurveTo(0.12 * s, 0.8 * s, -0.12 * s, 0.8 * s, -0.26 * s, 0.74 * s);
		body.bezierCurveTo(-0.48 * s, 0.6 * s, -0.5 * s, 0.25 * s, -0.43 * s, 0.0 * s);
		body.bezierCurveTo(-0.4 * s, -0.18 * s, -0.44 * s, -0.32 * s, -0.4 * s, -0.5 * s);
		body.bezierCurveTo(-0.32 * s, -0.78 * s, -0.12 * s, -1.0 * s, 0, -1.0 * s);
		body.closePath();

		g.save();
		const skin = g.createRadialGradient(-0.1 * s, -0.2 * s, 0.05 * s, 0, 0, 0.85 * s);
		skin.addColorStop(0, colours.frogLight);
		skin.addColorStop(0.6, colours.frogSkin);
		skin.addColorStop(1, colours.frogSkin);
		g.fillStyle = skin;
		g.fill(body);
		g.clip(body);

		// Les taches brunes du dos et des flancs, irrégulières
		for (let i = 0; i < 13; i++) {
			const x = lerp(-0.42, 0.42, rand()) * s;
			const y = lerp(-0.3, 0.68, rand()) * s;
			if (Math.abs(x) < 0.08 * s) continue;
			g.globalAlpha = lerp(0.45, 0.75, rand());
			g.fillStyle = colours.frogDark;
			g.beginPath();
			g.ellipse(x, y, lerp(0.04, 0.09, rand()) * s, lerp(0.03, 0.07, rand()) * s, rand() * Math.PI, 0, TAU);
			g.fill();
		}

		// Ligne claire au milieu du dos, du museau aux hanches
		g.globalAlpha = 0.4;
		g.strokeStyle = colours.frogRidge;
		g.lineWidth = 0.025 * s;
		g.beginPath();
		g.moveTo(0, -0.88 * s);
		g.quadraticCurveTo(0.01 * s, 0, 0, 0.72 * s);
		g.stroke();

		// Les deux bourrelets dorés, de l'arrière de l'œil jusqu'aux hanches, ombrés côté extérieur
		for (const side of [-1, 1]) {
			const ridge = () => {
				g.beginPath();
				g.moveTo(0.3 * side * s, -0.42 * s);
				g.bezierCurveTo(0.36 * side * s, -0.1 * s, 0.36 * side * s, 0.25 * s, 0.27 * side * s, 0.6 * s);
			};
			g.globalAlpha = 0.25;
			g.strokeStyle = colours.frogDark;
			g.lineWidth = 0.06 * s;
			g.save();
			g.translate(0.03 * side * s, 0);
			ridge();
			g.stroke();
			g.restore();
			g.globalAlpha = 0.5;
			g.strokeStyle = colours.frogRidge;
			g.lineWidth = 0.035 * s;
			ridge();
			g.stroke();
		}

		// Les flancs tournent dans l'ombre
		g.globalCompositeOperation = 'multiply';
		g.strokeStyle = colours.frogDark;
		for (const [w, a] of [[0.34, 0.12], [0.2, 0.14], [0.08, 0.16]]) {
			g.globalAlpha = a;
			g.lineWidth = w * s;
			g.stroke(body);
		}
		g.globalCompositeOperation = 'source-over';

		// Le tympan, un disque brun derrière chaque œil
		for (const side of [-1, 1]) {
			g.globalAlpha = 0.75;
			g.fillStyle = colours.frogDark;
			g.beginPath();
			g.arc(0.38 * side * s, -0.33 * s, 0.065 * s, 0, TAU);
			g.fill();
		}

		// Peau humide : de larges reflets doux et quelques éclats nets
		g.globalCompositeOperation = 'screen';
		softDot(g, px, -0.12 * s, -0.15 * s, 0.35 * s, colours.white, 0.22);
		softDot(g, px, 0.05 * s, 0.35 * s, 0.22 * s, colours.white, 0.14);
		g.globalCompositeOperation = 'source-over';
		g.fillStyle = colours.white;
		for (const [x, y, r] of [[-0.18, -0.1, 0.025], [0.12, 0.2, 0.02], [-0.08, 0.45, 0.018], [0.05, -0.7, 0.02]]) {
			g.globalAlpha = 0.7;
			g.beginPath();
			g.arc(x * s, y * s, r * s, 0, TAU);
			g.fill();
		}
		g.restore();

		// Les narines au bout du museau
		g.save();
		g.fillStyle = colours.frogDark;
		for (const side of [-1, 1]) {
			g.globalAlpha = 0.9;
			g.beginPath();
			g.ellipse(0.08 * side * s, -0.86 * s, 0.022 * s, 0.014 * s, 0, 0, TAU);
			g.fill();
		}

		// Les yeux saillants : l'orbite, l'iris doré piqueté, la pupille horizontale, un reflet
		for (const side of [-1, 1]) {
			const x = 0.3 * side * s;
			const y = -0.56 * s;
			g.globalAlpha = 0.6;
			g.fillStyle = colours.frogDark;
			g.beginPath();
			g.arc(x, y + 0.02 * s, 0.17 * s, 0, TAU);
			g.fill();
			g.globalAlpha = 1;
			const iris = g.createRadialGradient(x - 0.03 * s, y - 0.03 * s, 0, x, y, 0.14 * s);
			iris.addColorStop(0, colours.frogIris);
			iris.addColorStop(1, colours.frogDark);
			g.fillStyle = iris;
			g.beginPath();
			g.arc(x, y, 0.14 * s, 0, TAU);
			g.fill();
			g.fillStyle = colours.frogDark;
			for (let i = 0; i < 7; i++) {
				const a = rand() * TAU;
				const d = lerp(0.06, 0.12, rand()) * s;
				g.globalAlpha = 0.5;
				g.beginPath();
				g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.012 * s, 0, TAU);
				g.fill();
			}
			g.globalAlpha = 1;
			g.fillStyle = colours.ink;
			g.beginPath();
			g.ellipse(x, y, 0.08 * s, 0.04 * s, 0, 0, TAU);
			g.fill();
			// La paupière supérieure, un bourrelet de peau côté intérieur
			g.globalAlpha = 0.9;
			g.strokeStyle = colours.frogSkin;
			g.lineWidth = 0.05 * s;
			g.beginPath();
			g.arc(x, y, 0.14 * s, side > 0 ? Math.PI * 0.95 : -Math.PI * 0.45, side > 0 ? Math.PI * 1.45 : Math.PI * 0.05);
			g.stroke();
			g.globalAlpha = 0.9;
			g.fillStyle = colours.white;
			g.beginPath();
			g.arc(x - 0.045 * s, y - 0.05 * s, 0.028 * s, 0, TAU);
			g.fill();
		}
		g.restore();
	}

	function drawPad(pad, t) {
		const y = pad.y - window.scrollY;
		if (y < -pad.r * 2 || y > height + pad.r * 2) return;
		if (!pad.sprite) {
			pad.sprite = makeSprite(pad.r * 1.25, (g, px) => paintPad(g, px, pad.r, pad.seed));
			pad.shadow = makeSprite(pad.r * 1.25, (g, px) => paintPadShadow(g, px, pad.r, pad.seed));
		}
		const bob = Math.sin(t * 0.6 + pad.phase) * 0.05;
		const lift = Math.sin(t * 0.5 + pad.phase) * 2;
		const half = pad.r * 1.25;

		// L'ombre tombe sur le fond, décalée vers le bas à droite ; la feuille flotte au-dessus
		ctx.save();
		ctx.translate(pad.x + pad.r * 0.1, y + lift + pad.r * 0.15);
		ctx.rotate(pad.angle + bob);
		ctx.drawImage(pad.shadow, -half, -half, half * 2, half * 2);
		ctx.restore();
		ctx.save();
		ctx.translate(pad.x, y + lift);
		ctx.rotate(pad.angle + bob);
		ctx.drawImage(pad.sprite, -half, -half, half * 2, half * 2);
		ctx.restore();

		// Fleurs et grenouille restent droites, posées sur la feuille, à l'opposé de l'encoche
		const cx = pad.x - Math.cos(pad.angle) * pad.r * 0.2;
		const cy = y - Math.sin(pad.angle) * pad.r * 0.2;
		ctx.save();
		ctx.translate(cx, cy + lift);
		if (pad.lotus) {
			const size = pad.r * 0.58;
			if (!pad.flower) pad.flower = makeSprite(size * 1.2, (g, px) => paintLotus(g, px, size, pad.seed));
			const breathe = 1 + Math.sin(t * 0.8 + pad.phase) * 0.02;
			const extent = size * 1.2 * breathe;
			ctx.rotate(Math.sin(t * 0.4 + pad.phase) * 0.08);
			ctx.drawImage(pad.flower, -extent, -extent, extent * 2, extent * 2);
		} else if (pad.bud) {
			const size = pad.r * 0.45;
			if (!pad.flower) pad.flower = makeSprite(size * 0.7, (g, px) => paintBud(g, px, size));
			ctx.rotate(Math.sin(t * 0.7 + pad.phase) * 0.06);
			ctx.drawImage(pad.flower, -size * 0.7, -size * 0.7, size * 1.4, size * 1.4);
		} else if (pad.frog) {
			const size = pad.r * 0.42;
			if (!pad.flower) pad.flower = makeSprite(size * 1.5, (g, px) => paintFrog(g, px, size));
			// Elle respire : les flancs gonflent à peine
			const breath = 1 + Math.sin(t * 2.4 + pad.phase) * 0.012;
			ctx.rotate(-0.35);
			ctx.drawImage(pad.flower, -size * 1.5 * breath, -size * 1.5, size * 3 * breath, size * 3);
		}
		ctx.restore();
	}

	/* Pétales, libellule, miettes, ronds dans l'eau */
	function drawPetals(dt) {
		ctx.fillStyle = colours.petal;
		ctx.strokeStyle = colours.lotusDeep;
		ctx.lineWidth = 1;
		for (const p of petals) {
			p.sway += dt * 0.8;
			p.rot += p.spin * dt;
			p.x += (p.drift + Math.sin(p.sway) * 0.15) * dt * 60;
			p.y += (p.drift * 0.6) * dt * 60;
			if (p.x > width + 20) p.x = -20;
			if (p.y > height + 20) p.y = -20;
			ctx.save();
			ctx.translate(p.x, p.y);
			ctx.rotate(p.rot);
			ctx.beginPath();
			ctx.moveTo(0, p.size);
			ctx.bezierCurveTo(p.size * 0.9, p.size * 0.4, p.size * 0.7, -p.size * 0.8, p.size * 0.18, -p.size);
			ctx.lineTo(0, -p.size * 0.7);
			ctx.lineTo(-p.size * 0.18, -p.size);
			ctx.bezierCurveTo(-p.size * 0.7, -p.size * 0.8, -p.size * 0.9, p.size * 0.4, 0, p.size);
			ctx.fill();
			ctx.globalAlpha = 0.35;
			ctx.stroke();
			ctx.globalAlpha = 1;
			ctx.restore();
		}
	}

	function launchFly() {
		const fromLeft = Math.random() < 0.5;
		fly = {
			x: fromLeft ? -40 : width + 40,
			y: lerp(0.15, 0.7, Math.random()) * height,
			dir: fromLeft ? 1 : -1,
			hover: lerp(0.3, 0.7, Math.random()) * width,
			rest: 0,
			wave: Math.random() * TAU,
		};
	}

	function drawFly(dt) {
		if (!fly) {
			nextFly -= dt;
			if (nextFly <= 0) launchFly();
			return;
		}
		const passed = fly.dir > 0 ? fly.x > fly.hover : fly.x < fly.hover;
		if (passed && fly.rest === 0) fly.rest = 1.4;
		if (fly.rest > 0) {
			fly.rest = Math.max(0.0001, fly.rest - dt);
			if (fly.rest <= 0.001) { fly.rest = -1; }
		} else {
			fly.x += fly.dir * 3.2 * dt * 60;
			fly.wave += dt * 3;
			fly.y += Math.sin(fly.wave) * 0.9 * dt * 60;
		}
		if (fly.x < -60 || fly.x > width + 60) {
			fly = null;
			nextFly = lerp(14, 24, Math.random());
			return;
		}
		const s = 1.1 * Math.max(0.8, scale);
		const flutter = 0.55 + Math.abs(Math.sin(clock * 38)) * 0.45;
		ctx.save();
		ctx.translate(fly.x, fly.y + (fly.rest > 0 ? Math.sin(clock * 6) * 1.5 : 0));
		ctx.scale(fly.dir, 1);
		ctx.fillStyle = colours.wing;
		ctx.strokeStyle = colours.dragonfly;
		ctx.lineWidth = 0.8;
		for (const [x, a, l] of [[4, -1.2, 20], [4, 1.2, 20], [-2, -1.6, 17], [-2, 1.6, 17]]) {
			ctx.save();
			ctx.translate(x * s, 0);
			ctx.rotate(a);
			ctx.scale(1, flutter);
			ctx.beginPath();
			ctx.ellipse(l * s * 0.5, 0, l * s * 0.5, 4 * s, 0, 0, TAU);
			ctx.fill();
			ctx.globalAlpha = 0.5;
			ctx.stroke();
			ctx.globalAlpha = 1;
			ctx.restore();
		}
		ctx.fillStyle = colours.dragonfly;
		ctx.beginPath();
		ctx.ellipse(-12 * s, 0, 16 * s, 2 * s, 0, 0, TAU);
		ctx.fill();
		ctx.beginPath();
		ctx.ellipse(3 * s, 0, 5 * s, 3.2 * s, 0, 0, TAU);
		ctx.fill();
		ctx.beginPath();
		ctx.arc(9 * s, 0, 3.4 * s, 0, TAU);
		ctx.fill();
		ctx.restore();
	}

	function drawFood(dt) {
		ctx.fillStyle = colours.food;
		food = food.filter((pellet) => clock - pellet.born < 14);
		for (const pellet of food) {
			pellet.x += pellet.vx * dt * 60;
			pellet.y += pellet.vy * dt * 60;
			pellet.vx *= 0.98;
			pellet.vy *= 0.98;
			ctx.beginPath();
			ctx.arc(pellet.x, pellet.y, 3.2, 0, TAU);
			ctx.fill();
		}
	}

	function drawRings() {
		rings = rings.filter((ring) => clock - ring.born < 1.6);
		ctx.strokeStyle = colours.ring;
		for (const ring of rings) {
			const age = (clock - ring.born) / 1.6;
			ctx.globalAlpha = (1 - age) * 0.9;
			ctx.lineWidth = 2 * (1 - age) + 0.5;
			for (const k of [1, 0.6]) {
				ctx.beginPath();
				ctx.arc(ring.x, ring.y, ring.size * k * (0.3 + age * 1.6), 0, TAU);
				ctx.stroke();
			}
		}
		ctx.globalAlpha = 1;
	}

	function draw(dt) {
		ctx.clearRect(0, 0, width, height);
		const moving = dt > 0;
		if (moving) for (const fish of koi) steer(fish, dt);
		for (const fish of koi) drawKoi(fish);
		if (moving) drawFood(dt);
		drawRings();
		for (const pad of pads) drawPad(pad, clock);
		drawPetals(dt);
		if (moving && night < 0.5) drawFly(dt);
		if (moving && night !== nightTarget) {
			night += (nightTarget - night) * Math.min(1, dt * 3.5);
			if (Math.abs(nightTarget - night) < 0.004) night = nightTarget;
		}
		// Clair de lune : un voile bleu posé uniquement sur ce qui est déjà dessiné.
		if (night > 0.01) {
			ctx.save();
			ctx.globalCompositeOperation = 'source-atop';
			ctx.globalAlpha = night;
			ctx.fillStyle = colours.moonVeil;
			ctx.fillRect(0, 0, width, height);
			ctx.restore();
		}
		drawFireflies(dt);
	}

	function loop(time) {
		frame = 0;
		if (isStill() || document.hidden) return;
		const dt = last ? Math.min(0.05, (time - last) / 1000) : 1 / 60;
		last = time;
		clock += dt;
		draw(dt);
		frame = requestAnimationFrame(loop);
	}

	function render() {
		if (frame) cancelAnimationFrame(frame);
		frame = 0;
		last = 0;
		if (isStill()) { draw(0); return; }
		frame = requestAnimationFrame(loop);
	}

	// Le nénuphar sous le portrait de l'accueil : peint comme ceux de l'étang, encoche en bas à gauche,
	// ombre comprise, puis posé en image de fond (sans rien bloquer, après le premier dessin).
	function paintHeroLily() {
		const lily = document.querySelector('.lily');
		if (!lily) return;
		const r = (lily.getBoundingClientRect().width * 1.2) / 2;
		if (r < 10) return;
		const px = Math.min(window.devicePixelRatio || 1, 2);
		const extent = r * 1.25;
		const size = Math.ceil(extent * 2 * px);
		const seed = 4242;
		const flat = document.createElement('canvas');
		flat.width = flat.height = size;
		const g = flat.getContext('2d');
		g.translate(size / 2, size / 2);
		g.scale(px, px);
		paintPad(g, px, r, seed);
		const shadow = document.createElement('canvas');
		shadow.width = shadow.height = size;
		const sg = shadow.getContext('2d');
		sg.translate(size / 2, size / 2);
		sg.scale(px, px);
		paintPadShadow(sg, px, r, seed);
		// Les ombres de canevas ne tournent pas avec le repère : on peint à plat, puis on tourne l'image.
		const out = document.createElement('canvas');
		out.width = out.height = size;
		const o = out.getContext('2d');
		const notch = (133 * Math.PI) / 180;
		o.save();
		o.translate(size / 2 + r * 0.06 * px, size / 2 + r * 0.1 * px);
		o.rotate(notch);
		o.drawImage(shadow, -size / 2, -size / 2);
		o.restore();
		o.translate(size / 2, size / 2);
		o.rotate(notch);
		o.drawImage(flat, -size / 2, -size / 2);
		out.toBlob((blob) => {
			if (!blob) return;
			lily.style.setProperty('--lily-pad', `url("${URL.createObjectURL(blob)}")`);
			lily.classList.add('has-pad');
		});
	}

	// Une scène posée avant le premier dessin : les koïs ont déjà nagé quelques secondes.
	resize();
	buildZones();
	for (const fish of koi) if (blocked(fish.x, fish.y)) relocate(fish);
	for (let i = 0; i < 180; i++) { clock += 1 / 60; for (const fish of koi) steer(fish, 1 / 60); }
	rings = [];
	render();
	window.setTimeout(paintHeroLily, 120);

	window.addEventListener('resize', () => { resize(); buildZones(); render(); });
	new MutationObserver(scheduleZones).observe(document.body, { childList: true, subtree: true });
	document.fonts?.ready.then(scheduleZones);
	window.addEventListener('scroll', () => { if (isStill()) draw(0); }, { passive: true });
	document.addEventListener('visibilitychange', render);
	motionPreference.addEventListener('change', render);
	window.addEventListener('load', () => { buildPads(); buildZones(); if (isStill()) draw(0); });

	window.addEventListener('pointermove', (event) => {
		if (event.pointerType !== 'mouse') return;
		pointer = { x: event.clientX, y: event.clientY, at: clock };
	}, { passive: true });

	window.addEventListener('pointerdown', (event) => {
		if (isStill() || event.target.closest('a, button, summary, input, textarea, select, label, [data-featured-projects]')) return;
		if (zoneAt(event.clientX, event.clientY) >= 0) return;
		for (let i = 0; i < 4; i++) {
			food.push({
				x: event.clientX + (Math.random() - 0.5) * 24,
				y: event.clientY + (Math.random() - 0.5) * 24,
				vx: (Math.random() - 0.5) * 0.6,
				vy: (Math.random() - 0.5) * 0.6,
				born: clock,
			});
		}
		rings.push({ x: event.clientX, y: event.clientY, born: clock, size: 30 });
	});

	onThemeChange((toNight, instant) => {
		nightTarget = toNight ? 1 : 0;
		if (toNight) fly = null;
		if (instant || isStill()) night = nightTarget;
		if (isStill()) draw(0);
	});

	new MutationObserver(() => {
		const next = document.documentElement.classList.contains('is-pond-paused');
		if (next !== paused) { paused = next; render(); }
	}).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}
