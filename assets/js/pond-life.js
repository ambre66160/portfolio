import { motionPreference } from './motion-preference.js';

// La vie de l'étang, dessinée sur un canevas fixe au-dessus de l'eau et sous le contenu.
// Des koïs nagent dans l'écran, des nénuphars (certains fleuris, l'un avec une grenouille)
// défilent avec la page, des pétales dérivent et une libellule passe de temps en temps.
// Un clic sur l'eau jette quelques miettes : les koïs les plus proches viennent les manger.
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
		frog: get('--pond-frog'), frogBelly: get('--pond-frog-belly'), blush: get('--pond-blush'),
		petal: get('--pond-petal'), wing: get('--pond-wing'), dragonfly: get('--pond-dragonfly'),
		ring: get('--pond-ring'), food: get('--pond-food'),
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
const PATTERNS = [
	{ // Orenji ogon : orange franc, chaque écaille cernée
		base: 'orange', fin: 'orange', tip: 'gold', net: 0.55, sheen: 0.3, spots: [],
	},
	{ // Kohaku : blanc nacré, plaques rouges en touches d'écailles
		base: 'white', fin: 'white', tip: 'shade', net: 0.2, sheen: 0.22,
		spots: [spot(0.08, 0, 0.07, 1, 'red'), spot(0.36, 0.25, 0.14, 1, 'red'), spot(0.62, -0.3, 0.09, 0.85, 'red')],
	},
	{ // Papillon orange : longues nageoires qui passent de l'orange à l'or
		base: 'orange', fin: 'orange', tip: 'gold', net: 0.5, sheen: 0.3, long: true, spots: [],
	},
	{ // Taishō sanke : blanc, rouge et petites touches d'encre
		base: 'white', fin: 'white', tip: 'shade', net: 0.2, sheen: 0.22, stripes: true,
		spots: [spot(0.09, 0.1, 0.06, 0.9, 'red'), spot(0.42, -0.15, 0.13, 0.95, 'red'), spot(0.3, -0.62, 0.04, 0.42, 'ink'), spot(0.52, 0.58, 0.045, 0.45, 'ink'), spot(0.68, -0.35, 0.035, 0.38, 'ink')],
	},
	{ // Tête rouge sur corps nacré, comme au centre de la planche
		base: 'white', fin: 'white', tip: 'shade', net: 0.22, sheen: 0.24,
		spots: [spot(0.07, 0, 0.075, 1.2, 'red'), spot(0.5, 0.45, 0.05, 0.5, 'red')],
	},
	{ // Beni : orange marbré de rouge sur tout le dos
		base: 'orange', fin: 'orange', tip: 'white', net: 0.45, sheen: 0.26,
		spots: [spot(0.38, 0, 0.3, 1.25, 'red')],
	},
];

// Points de départ répartis dans l'écran, pour que les koïs ne partent pas en grappe.
const SLOTS = [[0.14, 0.25], [0.55, 0.2], [0.88, 0.35], [0.3, 0.82], [0.66, 0.78], [0.92, 0.85]];

function createKoi(rand, index, width, height, scale) {
	const len = lerp(125, 180, rand()) * scale;
	const count = 18;
	const angle = rand() * TAU;
	const slot = SLOTS[index % SLOTS.length];
	const x = (slot[0] + lerp(-0.05, 0.05, rand())) * width;
	const y = (slot[1] + lerp(-0.05, 0.05, rand())) * height;
	const seg = len / (count - 1);
	const pattern = PATTERNS[index % PATTERNS.length];

	// Les écailles, en coordonnées du corps : rang i le long de l'épine, position c sur la largeur.
	// Une écaille prend la couleur de la tache qui la couvre ; un bord irrégulier par tirage.
	const cells = [];
	for (let i = 2; i <= count - 4; i++) {
		const offsets = i % 2 ? [-0.78, -0.39, 0, 0.39, 0.78] : [-0.58, -0.19, 0.19, 0.58];
		const t = i / (count - 1);
		for (const c of offsets) {
			let colour = -1;
			for (const item of pattern.spots) {
				const dt = (t - item.t) / item.along;
				const ds = (c - item.side) / item.across;
				if (dt * dt + ds * ds < lerp(0.6, 1.3, rand())) colour = SPOT_COLOURS.indexOf(item.colour);
			}
			cells.push(i, c, colour, lerp(0.6, 0.95, rand()));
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
		cellCount: cells.length / 4,
		edges: pattern.spots.map(() => Array.from({ length: 18 }, () => lerp(0.8, 1.16, rand()))),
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

// Silhouette vue de dessus : museau arrondi, épaules larges, longue taille fine jusqu'à la queue.
function bodyWidth(t, max) {
	if (t < 0.12) return max * lerp(0.6, 0.9, smooth(t / 0.12));
	if (t < 0.32) return max * lerp(0.9, 1, smooth((t - 0.12) / 0.2));
	if (t < 0.88) return max * lerp(1, 0.2, smooth((t - 0.32) / 0.56));
	return max * lerp(0.2, 0.17, (t - 0.88) / 0.12);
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
				edge: Array.from({ length: 24 }, (_, k) => 1 + Math.sin(k * 0.9 + flower * 20) * 0.025 + lerp(-0.025, 0.025, rand())),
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

	/* Dessin des koïs, à l'aquarelle d'après la planche de référence.
	 * Rien n'est créé dans la boucle : chaque koï garde sa silhouette dans des tableaux typés. */
	let fade = 1; // visibilité du koï dessiné : il s'efface quand il plonge sous un texte

	function outline(fish) {
		undulate(fish);
		const pts = fish.body;
		const s = fish.shape;
		const n = s.n;
		const max = fish.len * 0.175;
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
		s.noseX = pts[0].x + Math.cos(s.forward) * s.widths[0] * 1.55;
		s.noseY = pts[0].y + Math.sin(s.forward) * s.widths[0] * 1.55;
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

	// Un lavis : un premier passage qui fuse sur les bords, puis le pigment qui se dépose au contour.
	function wash(fill, alpha, bleed, edge = fill) {
		ctx.save();
		ctx.globalAlpha = alpha * fade;
		ctx.fillStyle = fill;
		ctx.shadowColor = edge;
		ctx.shadowBlur = bleed * ratio;
		ctx.fill();
		ctx.restore();
		ctx.save();
		ctx.globalAlpha = alpha * 0.4 * fade;
		ctx.globalCompositeOperation = 'multiply';
		ctx.strokeStyle = edge;
		ctx.lineWidth = 1.3;
		ctx.stroke();
		ctx.restore();
	}

	// Dégradé d'une nageoire, de la base vers la pointe ; créé une fois par koï et par nageoire,
	// dans le repère local de la nageoire, puis réutilisé à chaque image.
	function finGradient(fish, key, length) {
		if (!fish.gradients[key]) {
			const gradient = ctx.createLinearGradient(0, 0, length, 0);
			gradient.addColorStop(0, colours[fish.pattern.fin]);
			gradient.addColorStop(0.5, colours[fish.pattern.fin]);
			gradient.addColorStop(1, colours[fish.pattern.tip]);
			fish.gradients[key] = gradient;
		}
		return fish.gradients[key];
	}

	// Nageoire en éventail, translucide, avec ses rayons
	function finFan(fish, key, x, y, angle, mirror, length, spread, alpha, stripes, base) {
		const rays = colours[DEEP[fish.pattern.fin]];
		ctx.save();
		ctx.translate(x, y);
		ctx.rotate(angle);
		ctx.scale(1, mirror);
		ctx.beginPath();
		ctx.moveTo(0, -spread * 0.12);
		ctx.bezierCurveTo(length * 0.3, -spread * 0.95, length * 0.85, -spread * 1.05, length, -spread * 0.35);
		ctx.quadraticCurveTo(length * 1.08, spread * 0.25, length * 0.78, spread * 0.6);
		ctx.bezierCurveTo(length * 0.5, spread * 0.62, length * 0.2, spread * 0.4, 0, spread * 0.12);
		ctx.closePath();
		wash(finGradient(fish, key, length), alpha, 2, colours[fish.pattern.fin]);
		ctx.save();
		ctx.clip();
		if (base) {
			ctx.globalAlpha = 0.7 * fade;
			ctx.fillStyle = colours.ink;
			ctx.beginPath();
			ctx.ellipse(0, 0, length * 0.3, spread * 0.6, 0, 0, TAU);
			ctx.fill();
		}
		ctx.globalCompositeOperation = 'multiply';
		for (let k = 0; k < 8; k++) {
			const a = lerp(-0.62, 0.5, k / 7);
			const stripe = stripes && (k === 2 || k === 5);
			ctx.globalAlpha = (stripe ? 0.6 : alpha * 0.5) * fade;
			ctx.strokeStyle = stripe ? colours.ink : rays;
			ctx.lineWidth = stripe ? 1.6 : 0.7;
			ctx.beginPath();
			ctx.moveTo(length * 0.06, 0);
			ctx.quadraticCurveTo(length * 0.5 * Math.cos(a), spread * Math.sin(a) * 0.9, length * Math.cos(a) * 1.02, spread * Math.sin(a) * 1.5);
			ctx.stroke();
		}
		ctx.restore();
		ctx.restore();
	}

	function drawTail(fish) {
		const pts = fish.body;
		const n = pts.length;
		const tail = pts[n - 1];
		const dir = Math.atan2(tail.y - pts[n - 3].y, tail.x - pts[n - 3].x);
		const long = fish.pattern.long;
		const sway = Math.sin(fish.swim - WAVE - 1.1) * (long ? 0.3 : 0.22);
		const curl = Math.sin(fish.swim - WAVE - 1.9) * (long ? 0.35 : 0.2);
		const L = fish.len * (long ? 0.52 : 0.3);
		const S = fish.len * (long ? 0.22 : 0.15);
		ctx.save();
		ctx.translate(tail.x - Math.cos(dir) * fish.seg * 0.6, tail.y - Math.sin(dir) * fish.seg * 0.6);
		ctx.rotate(dir + sway);
		ctx.beginPath();
		ctx.moveTo(0, -S * 0.2);
		ctx.bezierCurveTo(L * 0.4, -S * 0.45, L * 0.78, -S * (1.15 + curl), L * (1.02 + curl * 0.1), -S * (1.05 + curl));
		ctx.quadraticCurveTo(L * 0.66, -S * 0.25, L * 0.7, 0);
		ctx.quadraticCurveTo(L * 0.66, S * 0.25, L * (1.02 - curl * 0.1), S * (1.05 - curl));
		ctx.bezierCurveTo(L * 0.78, S * (1.15 - curl), L * 0.4, S * 0.45, 0, S * 0.2);
		ctx.closePath();
		wash(finGradient(fish, 'tail', L), long ? 0.7 : 0.62, 2.5, colours[fish.pattern.fin]);
		ctx.save();
		ctx.clip();
		ctx.globalCompositeOperation = 'multiply';
		ctx.strokeStyle = colours[DEEP[fish.pattern.fin]];
		ctx.lineWidth = 0.7;
		ctx.globalAlpha = 0.32 * fade;
		for (let k = 0; k < 13; k++) {
			const a = lerp(-1, 1, k / 12);
			ctx.beginPath();
			ctx.moveTo(0, a * S * 0.15);
			ctx.quadraticCurveTo(L * 0.5, a * S * 0.55, L * 1.05, a * S * (1.1 + (a < 0 ? curl : -curl)));
			ctx.stroke();
		}
		ctx.restore();
		ctx.restore();
	}

	// Un point du corps donné en coordonnées du poisson (t le long, side sur la largeur) :
	// il suit la courbure, si bien que les taches plient avec le koï au lieu de glisser dessus.
	let bx = 0;
	let by = 0;
	function bodyPoint(fish, s, t, side) {
		const f = t * (s.n - 1);
		const i = clamp(Math.floor(f), 0, s.n - 2);
		const u = f - i;
		const a = fish.body[i];
		const b = fish.body[i + 1];
		const dir = s.dirs[i] + wrapAngle(s.dirs[i + 1] - s.dirs[i]) * u;
		const w = Math.max(0, lerp(s.widths[i], s.widths[i + 1], u)) * side;
		bx = lerp(a.x, b.x, u) - Math.sin(dir) * w;
		by = lerp(a.y, b.y, u) + Math.cos(dir) * w;
	}

	// Tache : un lavis léger qui lie les écailles entre elles (plus franc sur la tête, où il n'y a pas d'écailles).
	function blobPath(fish, s, item, edge, shrink) {
		const steps = edge.length;
		const total = steps * 2;
		ctx.beginPath();
		for (let k = 0; k <= total; k++) {
			const a = (k / total) * TAU;
			const r = ((edge[(k >> 1) % steps] + edge[((k + 1) >> 1) % steps]) / 2) * shrink;
			bodyPoint(fish, s, item.t + Math.cos(a) * item.along * r, item.side + Math.sin(a) * item.across * r);
			if (k === 0) ctx.moveTo(bx, by);
			else ctx.lineTo(bx, by);
		}
		ctx.closePath();
	}

	// Les écailles, de la queue vers la tête pour que chacune chevauche la suivante :
	// une touche de couleur sur les taches, un liseré plus sombre sur toutes.
	function drawScales(fish, s) {
		const pts = fish.body;
		const cells = fish.cells;
		const netColour = colours[DEEP[fish.pattern.base]];
		const rx = fish.seg * 0.64;
		ctx.lineWidth = 0.9;
		for (let k = fish.cellCount - 1; k >= 0; k--) {
			const o = k * 4;
			const i = cells[o];
			const c = cells[o + 1];
			const ci = cells[o + 2];
			const dir = s.dirs[i];
			const w = s.widths[i];
			const x = pts[i].x - Math.sin(dir) * w * c;
			const y = pts[i].y + Math.cos(dir) * w * c;
			const ry = Math.max(1.5, w * 0.25);
			if (ci >= 0) {
				const key = SPOT_COLOURS[ci];
				ctx.globalCompositeOperation = 'source-over';
				ctx.globalAlpha = cells[o + 3] * fade;
				ctx.fillStyle = colours[key];
				ctx.beginPath();
				ctx.ellipse(x, y, rx, ry, dir, 0, TAU);
				ctx.fill();
				ctx.globalCompositeOperation = 'multiply';
				ctx.globalAlpha = 0.5 * fade;
				ctx.strokeStyle = colours[DEEP[key]];
			} else {
				ctx.globalCompositeOperation = 'multiply';
				ctx.globalAlpha = fish.pattern.net * fade;
				ctx.strokeStyle = netColour;
			}
			ctx.beginPath();
			ctx.ellipse(x, y, rx, ry, dir, Math.PI - 1.25, Math.PI + 1.25);
			ctx.stroke();
		}
		ctx.globalCompositeOperation = 'source-over';
	}

	// Grain du papier : des points de pigment fixes, comme sur une feuille d'aquarelle.
	let grain = null;
	function buildGrain() {
		const tile = document.createElement('canvas');
		tile.width = tile.height = 160;
		const g = tile.getContext('2d');
		const rand = seeded(11);
		g.fillStyle = colours.shade;
		for (let i = 0; i < 1400; i++) {
			g.globalAlpha = lerp(0.15, 0.7, rand());
			g.beginPath();
			g.arc(rand() * 160, rand() * 160, lerp(0.3, 1.3, rand()), 0, TAU);
			g.fill();
		}
		grain = ctx.createPattern(tile, 'repeat');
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
		ctx.shadowBlur = fish.len * 0.07 * ratio;
		ctx.shadowOffsetX = (away + fish.len * 0.08) * ratio;
		ctx.shadowOffsetY = fish.len * 0.13 * ratio;
		tracePath(s, -away, 0);
		ctx.fillStyle = colours.shadow;
		ctx.fill();
		ctx.restore();

		// Nageoires pelviennes, pectorales et queue, sous le corps
		const pel = Math.round((n - 1) * 0.56);
		for (let side = -1; side <= 1; side += 2) {
			const w = s.widths[pel] * 0.75;
			const d = s.dirs[pel];
			finFan(fish, 'pel', pts[pel].x - Math.sin(d) * w * side, pts[pel].y + Math.cos(d) * w * side, d + Math.PI - side * 0.75, side, fish.len * (long ? 0.17 : 0.12), fish.len * 0.045, 0.55, false, false);
		}
		const pec = Math.round((n - 1) * 0.2);
		for (let side = -1; side <= 1; side += 2) {
			const w = s.widths[pec] * 0.82;
			const d = s.dirs[pec];
			finFan(fish, 'pec', pts[pec].x - Math.sin(d) * w * side, pts[pec].y + Math.cos(d) * w * side, d + Math.PI - side * (0.95 + paddle), side, fish.len * (long ? 0.34 : 0.24), fish.len * (long ? 0.13 : 0.1), 0.6, pattern.stripes, false);
		}
		drawTail(fish);

		// Halo mouillé, puis le lavis du corps
		ctx.save();
		tracePath(s);
		ctx.globalAlpha = 0.18 * fade;
		ctx.fillStyle = deep;
		ctx.shadowColor = deep;
		ctx.shadowBlur = fish.len * 0.06 * ratio;
		ctx.fill();
		ctx.restore();
		tracePath(s);
		wash(base, 0.96, 3.5);

		ctx.save();
		tracePath(s);
		ctx.clip();
		for (let k = 0; k < pattern.spots.length; k++) {
			const item = pattern.spots[k];
			blobPath(fish, s, item, fish.edges[k], 1);
			wash(colours[item.colour], item.t < 0.15 ? 0.88 : 0.32, 3, colours[item.colour]);
		}
		drawScales(fish, s);

		// Modelé : les flancs plus sombres (lavande sur le blanc, orange brûlé sur l'orange)
		ctx.globalCompositeOperation = 'multiply';
		ctx.globalAlpha = 0.3 * fade;
		ctx.strokeStyle = deep;
		ctx.lineWidth = s.max * 0.85;
		tracePath(s);
		ctx.stroke();
		if (!grain) buildGrain();
		ctx.globalAlpha = 0.14 * fade;
		ctx.fillStyle = grain;
		ctx.fill();
		ctx.globalCompositeOperation = 'source-over';

		// Reflet côté lumière (la lumière vient d'en haut à gauche)
		ctx.globalAlpha = pattern.sheen * fade;
		ctx.strokeStyle = colours.white;
		ctx.lineWidth = s.max * 0.34;
		ctx.lineCap = 'round';
		ctx.shadowColor = colours.white;
		ctx.shadowBlur = 6 * ratio;
		ctx.beginPath();
		const end = Math.round(n * 0.62);
		for (let i = 2; i < end; i++) {
			let nx = -Math.sin(s.dirs[i]);
			let ny = Math.cos(s.dirs[i]);
			if (nx * -0.6 + ny * -0.8 < 0) { nx = -nx; ny = -ny; }
			const x = pts[i].x + nx * s.widths[i] * 0.34;
			const y = pts[i].y + ny * s.widths[i] * 0.34;
			if (i === 2) ctx.moveTo(x, y);
			else ctx.lineTo(x, y);
		}
		ctx.stroke();
		ctx.restore();

		// Nageoire dorsale : un ruban le long du dos, qui suit la nage
		ctx.save();
		ctx.globalCompositeOperation = 'multiply';
		ctx.globalAlpha = 0.28 * fade;
		ctx.strokeStyle = colours[DEEP[pattern.fin]];
		ctx.lineCap = 'round';
		const from = Math.round((n - 1) * 0.36);
		const to = Math.round((n - 1) * 0.74);
		for (let i = from; i < to; i++) {
			const lean = Math.sin(fish.swim - i * 0.35) * s.widths[i] * 0.18;
			const d = s.dirs[i];
			ctx.lineWidth = Math.max(1, s.max * 0.16 * (1 - (i - from) / (to - from)) + 1);
			ctx.beginPath();
			ctx.moveTo(pts[i].x - Math.sin(d) * lean, pts[i].y + Math.cos(d) * lean);
			ctx.lineTo(pts[i + 1].x - Math.sin(d) * lean, pts[i + 1].y + Math.cos(d) * lean);
			ctx.stroke();
		}
		ctx.restore();

		// Barbillons et yeux
		const f = s.forward;
		const w0 = s.widths[0];
		ctx.save();
		ctx.strokeStyle = deep;
		ctx.globalCompositeOperation = 'multiply';
		ctx.globalAlpha = 0.6 * fade;
		ctx.lineWidth = 1;
		ctx.lineCap = 'round';
		for (let side = -1; side <= 1; side += 2) {
			const sx = s.noseX - Math.cos(f) * w0 * 0.35 - Math.sin(f) * w0 * 0.28 * side;
			const sy = s.noseY - Math.sin(f) * w0 * 0.35 + Math.cos(f) * w0 * 0.28 * side;
			const out = f + side * 0.75;
			ctx.beginPath();
			ctx.moveTo(sx, sy);
			ctx.quadraticCurveTo(sx + Math.cos(f + side * 0.3) * w0 * 0.3, sy + Math.sin(f + side * 0.3) * w0 * 0.3, sx + Math.cos(out) * w0 * 0.42, sy + Math.sin(out) * w0 * 0.42);
			ctx.stroke();
		}
		ctx.restore();

		ctx.save();
		ctx.globalAlpha = fade;
		for (let side = -1; side <= 1; side += 2) {
			const d = s.dirs[1];
			const w = s.widths[1] * 0.86;
			const ex = pts[1].x - Math.sin(d) * w * side;
			const ey = pts[1].y + Math.cos(d) * w * side;
			const r = Math.max(1.6, fish.len * 0.016);
			ctx.fillStyle = colours.ink;
			ctx.beginPath();
			ctx.ellipse(ex, ey, r * 1.25, r, d, 0, TAU);
			ctx.fill();
			ctx.fillStyle = colours.white;
			ctx.beginPath();
			ctx.arc(ex + Math.cos(d) * r * 0.35, ey + Math.sin(d) * r * 0.35, r * 0.35, 0, TAU);
			ctx.fill();
		}
		ctx.restore();
		fade = 1;
	}

	/* Nénuphars, lotus, grenouille, à l'aquarelle */
	function petal(length, breadth) {
		ctx.beginPath();
		ctx.moveTo(0, 0);
		ctx.bezierCurveTo(breadth, -length * 0.3, breadth * 0.75, -length * 0.82, 0, -length);
		ctx.bezierCurveTo(-breadth * 0.75, -length * 0.82, -breadth, -length * 0.3, 0, 0);
		ctx.closePath();
	}

	// Un pétale peint : pâle à la base, rose vif à la pointe, une nervure, le pigment au bord.
	function paintPetal(length, breadth, alpha, tip) {
		petal(length, breadth);
		const gradient = ctx.createLinearGradient(0, 0, 0, -length);
		gradient.addColorStop(0, colours.petal);
		gradient.addColorStop(0.55, colours.lotus);
		gradient.addColorStop(1, tip);
		ctx.save();
		ctx.globalAlpha = alpha;
		ctx.fillStyle = gradient;
		ctx.shadowColor = colours.lotus;
		ctx.shadowBlur = 2.5 * ratio;
		ctx.fill();
		ctx.restore();
		ctx.save();
		ctx.globalCompositeOperation = 'multiply';
		ctx.globalAlpha = alpha * 0.45;
		ctx.strokeStyle = colours.lotusDeep;
		ctx.lineWidth = 1;
		ctx.stroke();
		ctx.globalAlpha = alpha * 0.25;
		ctx.beginPath();
		ctx.moveTo(0, -length * 0.1);
		ctx.quadraticCurveTo(breadth * 0.08, -length * 0.5, 0, -length * 0.88);
		ctx.stroke();
		ctx.restore();
	}

	function drawLotus(size, t) {
		const breathe = 1 + Math.sin(t * 0.8) * 0.025;
		const layers = [
			{ n: 8, len: 1, breadth: 0.44, alpha: 0.72, tip: colours.lotusDeep, turn: 0 },
			{ n: 8, len: 0.8, breadth: 0.42, alpha: 0.8, tip: colours.lotusDeep, turn: Math.PI / 8 },
			{ n: 5, len: 0.55, breadth: 0.4, alpha: 0.85, tip: colours.lotus, turn: 0.3 },
		];
		for (const layer of layers) {
			for (let i = 0; i < layer.n; i++) {
				ctx.save();
				ctx.rotate(layer.turn + (i * TAU) / layer.n + Math.sin(i * 7.3) * 0.08);
				paintPetal(size * layer.len * breathe * (1 + Math.sin(i * 3.1) * 0.06), size * layer.breadth * layer.len, layer.alpha, layer.tip);
				ctx.restore();
			}
		}
		// Le cœur : la capsule jaune et sa couronne d'étamines
		ctx.save();
		ctx.fillStyle = colours.lotusHeart;
		ctx.shadowColor = colours.lotusHeart;
		ctx.shadowBlur = 3 * ratio;
		ctx.beginPath();
		ctx.arc(0, 0, size * 0.16, 0, TAU);
		ctx.fill();
		ctx.restore();
		ctx.save();
		ctx.globalCompositeOperation = 'multiply';
		ctx.fillStyle = colours.food;
		ctx.globalAlpha = 0.55;
		for (let i = 0; i < 14; i++) {
			const a = (i * TAU) / 14;
			ctx.beginPath();
			ctx.arc(Math.cos(a) * size * 0.2, Math.sin(a) * size * 0.2, size * 0.022, 0, TAU);
			ctx.fill();
		}
		for (let i = 0; i < 5; i++) {
			const a = (i * TAU) / 5 + 0.4;
			ctx.beginPath();
			ctx.arc(Math.cos(a) * size * 0.08, Math.sin(a) * size * 0.08, size * 0.018, 0, TAU);
			ctx.fill();
		}
		ctx.restore();
	}

	function drawBud(size) {
		// Sépales verts puis le bouton, du vert au rose
		ctx.save();
		ctx.fillStyle = colours.padDeep;
		ctx.globalAlpha = 0.85;
		ctx.shadowColor = colours.padDeep;
		ctx.shadowBlur = 2 * ratio;
		for (const side of [-1, 1]) {
			ctx.save();
			ctx.rotate(side * 0.55);
			petal(size * 0.55, size * 0.2);
			ctx.fill();
			ctx.restore();
		}
		ctx.restore();
		petal(size, size * 0.5);
		const gradient = ctx.createLinearGradient(0, 0, 0, -size);
		gradient.addColorStop(0, colours.padVein);
		gradient.addColorStop(0.35, colours.petal);
		gradient.addColorStop(1, colours.lotusDeep);
		ctx.save();
		ctx.globalAlpha = 0.9;
		ctx.fillStyle = gradient;
		ctx.shadowColor = colours.lotus;
		ctx.shadowBlur = 2.5 * ratio;
		ctx.fill();
		ctx.restore();
		ctx.save();
		ctx.globalCompositeOperation = 'multiply';
		ctx.globalAlpha = 0.4;
		ctx.strokeStyle = colours.lotusDeep;
		ctx.lineWidth = 1;
		ctx.stroke();
		ctx.beginPath();
		ctx.moveTo(0, -size * 0.1);
		ctx.quadraticCurveTo(size * 0.12, -size * 0.55, 0, -size * 0.96);
		ctx.stroke();
		ctx.restore();
	}

	function drawFrog(size, t) {
		const blink = (t % 4.2) < 0.14;
		const breath = 1 + Math.sin(t * 2.4) * 0.03;
		ctx.fillStyle = colours.frog;
		// pattes arrière
		for (const side of [-1, 1]) {
			ctx.beginPath();
			ctx.ellipse(side * size * 0.62, size * 0.32, size * 0.34, size * 0.2, side * 0.5, 0, TAU);
			ctx.fill();
		}
		ctx.beginPath();
		ctx.ellipse(0, 0, size * 0.78 * breath, size * 0.62, 0, 0, TAU);
		ctx.fill();
		ctx.fillStyle = colours.frogBelly;
		ctx.beginPath();
		ctx.ellipse(0, size * 0.2, size * 0.45 * breath, size * 0.34, 0, 0, TAU);
		ctx.fill();
		for (const side of [-1, 1]) {
			ctx.fillStyle = colours.frog;
			ctx.beginPath();
			ctx.arc(side * size * 0.38, -size * 0.5, size * 0.27, 0, TAU);
			ctx.fill();
			ctx.fillStyle = colours.white;
			ctx.beginPath();
			ctx.arc(side * size * 0.38, -size * 0.52, size * 0.18, 0, TAU);
			ctx.fill();
			ctx.fillStyle = colours.ink;
			if (blink) {
				ctx.fillRect(side * size * 0.38 - size * 0.12, -size * 0.53, size * 0.24, size * 0.04);
			} else {
				ctx.beginPath();
				ctx.arc(side * size * 0.38, -size * 0.5, size * 0.09, 0, TAU);
				ctx.fill();
			}
			ctx.fillStyle = colours.blush;
			ctx.globalAlpha = 0.8;
			ctx.beginPath();
			ctx.ellipse(side * size * 0.5, -size * 0.08, size * 0.12, size * 0.07, 0, 0, TAU);
			ctx.fill();
			ctx.globalAlpha = 1;
		}
		ctx.strokeStyle = colours.ink;
		ctx.lineWidth = Math.max(1.2, size * 0.04);
		ctx.lineCap = 'round';
		ctx.beginPath();
		ctx.arc(0, -size * 0.14, size * 0.12, 0.25 * Math.PI, 0.75 * Math.PI);
		ctx.stroke();
	}

	// La feuille de nénuphar : un bord irrégulier, plusieurs lavis, des nervures peintes et le grain du papier.
	function padShape(pad, dx = 0, dy = 0) {
		const notch = 0.3;
		const steps = pad.edge.length;
		const point = (k) => {
			const a = notch + (k / steps) * (TAU - 2 * notch);
			const r = pad.r * pad.edge[Math.min(k, steps - 1)];
			return { x: dx + Math.cos(a) * r, y: dy + Math.sin(a) * r };
		};
		ctx.beginPath();
		ctx.moveTo(dx, dy);
		const first = point(0);
		ctx.lineTo(first.x, first.y);
		for (let k = 1; k < steps; k++) {
			const here = point(k);
			const next = point(k + 1);
			ctx.quadraticCurveTo(here.x, here.y, (here.x + next.x) / 2, (here.y + next.y) / 2);
		}
		const last = point(steps);
		ctx.lineTo(last.x, last.y);
		ctx.closePath();
	}

	function drawPad(pad, t) {
		const y = pad.y - window.scrollY;
		if (y < -pad.r * 2 || y > height + pad.r * 2) return;
		const bob = Math.sin(t * 0.6 + pad.phase) * 0.05;
		ctx.save();
		ctx.translate(pad.x, y + Math.sin(t * 0.5 + pad.phase) * 2);
		ctx.rotate(pad.angle + bob);

		// Ombre floue sur l'eau
		const away = 10000;
		ctx.save();
		ctx.shadowColor = colours.shadow;
		ctx.shadowBlur = pad.r * 0.12 * ratio;
		ctx.shadowOffsetX = (away + pad.r * 0.08) * ratio;
		ctx.shadowOffsetY = pad.r * 0.12 * ratio;
		padShape(pad, -away, 0);
		ctx.fillStyle = colours.shadow;
		ctx.fill();
		ctx.restore();

		// Premier lavis, qui fuse sur le bord
		padShape(pad);
		ctx.save();
		ctx.globalAlpha = 0.86;
		ctx.fillStyle = colours.pad;
		ctx.shadowColor = colours.pad;
		ctx.shadowBlur = 4 * ratio;
		ctx.fill();
		ctx.restore();

		ctx.save();
		padShape(pad);
		ctx.clip();
		// Une flaque plus claire côté lumière, une plus sombre côté ombre
		ctx.globalAlpha = 0.45;
		ctx.fillStyle = colours.padVein;
		ctx.beginPath();
		ctx.ellipse(-pad.r * 0.25, -pad.r * 0.2, pad.r * 0.55, pad.r * 0.42, pad.phase, 0, TAU);
		ctx.shadowColor = colours.padVein;
		ctx.shadowBlur = pad.r * 0.2 * ratio;
		ctx.fill();
		ctx.shadowBlur = 0;
		ctx.globalCompositeOperation = 'multiply';
		ctx.globalAlpha = 0.3;
		ctx.fillStyle = colours.padDeep;
		ctx.beginPath();
		ctx.ellipse(pad.r * 0.35, pad.r * 0.3, pad.r * 0.5, pad.r * 0.35, pad.phase + 1, 0, TAU);
		ctx.fill();
		// Le pigment qui se dépose au bord
		ctx.globalAlpha = 0.32;
		ctx.strokeStyle = colours.padDeep;
		ctx.lineWidth = pad.r * 0.14;
		padShape(pad);
		ctx.stroke();
		// Nervures, légèrement courbes, du centre vers le bord
		ctx.globalAlpha = 0.35;
		ctx.lineWidth = Math.max(0.8, pad.r * 0.014);
		ctx.lineCap = 'round';
		for (let i = 0; i < 11; i++) {
			const a = 0.55 + (i * (TAU - 1.1)) / 10;
			const bend = Math.sin(i * 2.7) * 0.08;
			ctx.beginPath();
			ctx.moveTo(Math.cos(a) * pad.r * 0.06, Math.sin(a) * pad.r * 0.06);
			ctx.quadraticCurveTo(Math.cos(a + bend) * pad.r * 0.5, Math.sin(a + bend) * pad.r * 0.5, Math.cos(a) * pad.r * 0.88, Math.sin(a) * pad.r * 0.88);
			ctx.stroke();
		}
		if (!grain) buildGrain();
		ctx.globalAlpha = 0.2;
		ctx.fillStyle = grain;
		ctx.fillRect(-pad.r * 1.2, -pad.r * 1.2, pad.r * 2.4, pad.r * 2.4);
		ctx.restore();

		// Contour discret, comme un trait de pinceau qui sèche
		ctx.save();
		ctx.globalCompositeOperation = 'multiply';
		ctx.globalAlpha = 0.4;
		ctx.strokeStyle = colours.padDeep;
		ctx.lineWidth = 1.2;
		padShape(pad);
		ctx.stroke();
		ctx.restore();
		ctx.restore();

		// Fleurs et grenouille restent droites, posées sur la feuille
		const cx = pad.x - Math.cos(pad.angle) * pad.r * 0.2;
		const cy = y - Math.sin(pad.angle) * pad.r * 0.2;
		ctx.save();
		ctx.translate(cx, cy + Math.sin(t * 0.5 + pad.phase) * 2);
		if (pad.lotus) {
			ctx.rotate(Math.sin(t * 0.4 + pad.phase) * 0.08);
			drawLotus(pad.r * 0.58, t + pad.phase);
		} else if (pad.bud) {
			ctx.rotate(-0.2 + Math.sin(t * 0.7 + pad.phase) * 0.06);
			drawBud(pad.r * 0.45);
		} else if (pad.frog) {
			drawFrog(pad.r * 0.42, t + pad.phase);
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
		if (moving) drawFly(dt);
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

	// Une scène posée avant le premier dessin : les koïs ont déjà nagé quelques secondes.
	resize();
	buildZones();
	for (const fish of koi) if (blocked(fish.x, fish.y)) relocate(fish);
	for (let i = 0; i < 180; i++) { clock += 1 / 60; for (const fish of koi) steer(fish, 1 / 60); }
	rings = [];
	render();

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

	new MutationObserver(() => {
		const next = document.documentElement.classList.contains('is-pond-paused');
		if (next !== paused) { paused = next; render(); }
	}).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}
