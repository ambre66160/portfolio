import { getProjects } from './api.js';

const element = (tag, className, text) => {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
};

const safeAssetUrl = (value) => {
	if (typeof value !== 'string' || value === '') return '';
	try {
		const url = new URL(value, document.baseURI);
		return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
	} catch {
		return '';
	}
};

const projectUrl = (slug) => `projet-detail/?slug=${encodeURIComponent(slug)}`;

// Accueil : une carte qui flotte, la capture du projet en grand, le titre comme lien.
function featuredCard(project, index) {
	const article = element('article', 'drift-card');
	article.style.setProperty('--drift', String(index));
	const imageUrl = safeAssetUrl(project.image_hero);
	const shot = element('figure', 'drift-card__shot');
	if (imageUrl) {
		const image = element('img');
		image.src = imageUrl;
		image.alt = `Aperçu du projet ${project.title}`;
		image.loading = 'lazy';
		image.decoding = 'async';
		shot.append(image);
	} else {
		shot.classList.add('drift-card__shot--empty');
		shot.append(element('span', '', project.title));
	}

	const body = element('div', 'drift-card__body');
	const meta = element('p', 'drift-card__meta', [project.type, project.duration].filter(Boolean).join(', '));
	const title = element('h3', 'drift-card__title');
	const link = element('a', 'drift-card__link', project.title);
	link.href = projectUrl(project.slug);
	title.append(link);
	const tags = element('ul', 'drift-card__tags');
	tags.setAttribute('aria-label', 'Technologies utilisées');
	(project.technologies || []).forEach((technology) => tags.append(element('li', '', technology)));
	body.append(meta, title, element('p', 'drift-card__role', project.role), element('p', 'drift-card__text', project.subtitle), tags, element('span', 'drift-card__cta', 'Découvrir le projet'));
	article.append(shot, body);
	return article;
}

// Page Projets : une carte par projet, posée comme une feuille sur l'eau, l'image d'un côté, le texte de l'autre.
function projectListCard(project, index) {
	const article = element('article', 'pad-card');
	article.style.setProperty('--pad', String(index));
	const shot = element('figure', 'pad-card__shot');
	const imageUrl = safeAssetUrl(project.image_hero);
	if (imageUrl) {
		const image = element('img');
		image.src = imageUrl;
		image.alt = `Aperçu du projet ${project.title}`;
		image.loading = index < 2 ? 'eager' : 'lazy';
		image.decoding = 'async';
		shot.append(image);
	} else {
		shot.classList.add('pad-card__shot--empty');
		shot.append(element('span', '', project.title));
	}

	const body = element('div', 'pad-card__body');
	const title = element('h2', 'pad-card__title');
	const link = element('a', 'pad-card__link', project.title);
	link.href = projectUrl(project.slug);
	title.append(link);
	const technologies = element('ul', 'bubbles');
	technologies.setAttribute('aria-label', 'Technologies utilisées');
	(project.technologies || []).forEach((technology) => technologies.append(element('li', '', technology)));
	const actions = element('div', 'pad-card__actions');
	actions.append(element('span', 'pad-card__cta', 'Lire l’étude de cas'));
	(project.links || []).forEach((item) => {
		const linkUrl = safeExternalUrl(item.url);
		if (!linkUrl) return;
		const external = element('a', 'pad-card__external', item.label);
		external.href = linkUrl;
		external.target = '_blank';
		external.rel = 'noreferrer';
		external.setAttribute('aria-label', `${item.label} (ouvre un nouvel onglet)`);
		actions.append(external);
	});
	body.append(
		element('p', 'pad-card__meta', [project.type, project.duration].filter(Boolean).join(', ')),
		title,
		element('p', 'pad-card__role', project.role),
		element('p', 'pad-card__text', project.subtitle),
		technologies,
		actions,
	);
	article.append(shot, body);
	return article;
}

function safeExternalUrl(value) {
	try {
		const url = new URL(value);
		return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
	} catch {
		return '';
	}
}

// Date de début extraite de `duration` (« 29/06/2026 - … » ou « 2022-2023 »).
function startTime(project) {
	const duration = String(project.duration || '');
	const full = duration.match(/(\d{2})\/(\d{2})\/(\d{4})/);
	if (full) return Date.UTC(Number(full[3]), Number(full[2]) - 1, Number(full[1]));
	const year = duration.match(/\d{4}/);
	return year ? Date.UTC(Number(year[0]), 0, 1) : Infinity;
}

async function render(root, isHomePage) {
	root.classList.add('is-loading');
	root.setAttribute('aria-busy', 'true');
	try {
		const projects = [...(await getProjects())].sort((a, b) => startTime(a) - startTime(b));
		const visibleProjects = isHomePage ? projects.slice(-3) : projects;
		const fragment = document.createDocumentFragment();
		visibleProjects.forEach((project, index) => fragment.append(isHomePage ? featuredCard(project, index) : projectListCard(project, index)));
		root.replaceChildren(fragment);
		root.classList.toggle('is-empty', visibleProjects.length === 0);
		root.classList.remove('is-error');
		const count = document.querySelector('[data-project-count]');
		if (count) count.textContent = `${projects.length} projets, du plus ancien au plus récent`;
	} catch (error) {
		root.replaceChildren(element('p', 'data-message', error.message));
		root.classList.add('is-error');
	} finally {
		root.classList.remove('is-loading');
		root.setAttribute('aria-busy', 'false');
	}
}

const featuredRoot = document.querySelector('[data-featured-projects]');
if (featuredRoot) render(featuredRoot, true);

const allProjectsRoot = document.querySelector('[data-project-list]');
if (allProjectsRoot) render(allProjectsRoot, false);
