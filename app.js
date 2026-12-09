const { references, entries } = window.atlasData;
const { edges: referenceEdges, entries: bondEntries } = window.glycanLinks;
const { scores: linkageScores } = window.linkageSasa;
const layouts = {
  '7T1X': { 5: [12, 72], 4: [29, 72], 3: [46, 72], 7: [29, 23], 6: [46, 23], 2: [65, 48], 1: [86, 48] },
  '7T1W': { 4: [16, 48], 3: [39, 48], 2: [62, 48], 1: [85, 48] },
};
const sugars = [
  { code: 'BXX', name: 'β-D-arabinofuranose', short: 'β-Araf', color: '#f6ad83' },
  { code: 'BXY', name: 'α-D-arabinofuranose', short: 'α-Araf', color: '#7edbd1' },
  { code: 'MAN', name: 'α-D-mannopyranose', short: 'α-Manp', color: '#e9d47c' },
];
const classes = {
  enzyme: 'Enzyme', lectin_or_CBM: 'Lectin or CBM', transport_protein: 'Transport protein',
  incidental: 'Incidental / unclassified',
};
const occurrenceLabels = ['', 'Non-polymer', 'Oligosaccharide', 'Non-polymer + oligosaccharide'];
const pageSize = 7;
const format = new Intl.NumberFormat('en-US');
const formatArea = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const byId = (id) => document.getElementById(id);
const canvas = byId('scene');
const context = canvas.getContext('2d');
const selectReference = byId('reference');
const state = { selection: null, viewedEntry: null, showAll: false, occurrenceBeforeBond: null, page: 0, rx: -0.13, ry: 0.14, zoom: 1 };
let activeModel;
let markerButtons = [];
let viewport = { width: 0, height: 0 };
let drag = null;
let drawRequested = false;

const entriesSorted = [...entries].sort((a, b) => {
  const priority = (e) => e[0] in references ? 0 : e[1] === 'lectin_or_CBM' ? 1 : e[2] ? 2 : e[1] !== 'incidental' ? 3 : 4;
  return priority(a) - priority(b) || a[0].localeCompare(b[0]);
});
const searchTexts = new Map(entries.map((entry) => [entry[0], `${entry[0]} ${entry[4]} ${entry[5]}`.toLowerCase()]));
const sugarCounts = sugars.map((_, index) => entries.filter((entry) => entry[3][index]).length);
const linkageNames = new Map(Object.entries(referenceEdges).flatMap(([reference, edges]) =>
  edges.map((edge) => [edge.key, edgeName(edge, references[reference])])));
const bestLinkageByEntry = new Map();
for (const [key, measurements] of Object.entries(linkageScores)) {
  for (const [id, measurement] of Object.entries(measurements)) {
    const previous = bestLinkageByEntry.get(id);
    if (measurement.n && (!previous || measurement.median > previous.measurement.median)) {
      bestLinkageByEntry.set(id, { key, measurement });
    }
  }
}

function add(parent, tag, content, className = '') {
  const item = document.createElement(tag);
  if (content) item.textContent = content;
  if (className) item.className = className;
  parent.append(item);
  return item;
}

function sugarFor(code) {
  return sugars.find((sugar) => sugar.code === code);
}

function edgeId(edge) {
  return `${edge.from}-${edge.to}`;
}

function edgeName(edge, model = activeModel) {
  const short = (number) => sugarFor(model.residues.find((residue) => residue.number === number).code).short;
  return `${short(edge.from)} ${edge.label} ${short(edge.to)}`;
}

function setSelection(selection) {
  state.selection = selection?.id === state.selection?.id ? null : selection;
  state.page = 0;
  if (state.viewedEntry) showReference();
  updateSelection();
  renderResults();
  scheduleDraw();
}

function filterSugar(code, number) {
  return setSelection({ id: number ? `residue-${number}` : code, code, number });
}

function updateSelection() {
  const selection = state.selection;
  const selectedEdge = selection?.edge;
  for (const button of document.querySelectorAll('button[data-sugar]')) {
    const number = Number(button.dataset.residue);
    const pressed = selectedEdge
      ? number === selectedEdge.from || number === selectedEdge.to
      : button.dataset.sugar === selection?.code && (!number || !selection.number || number === selection.number);
    button.setAttribute('aria-pressed', String(pressed));
  }
  for (const button of document.querySelectorAll('button[data-bond]')) {
    button.setAttribute('aria-pressed', String(button.dataset.bond === selection?.id));
  }
  byId('clear').hidden = !selection;
  const occurrence = byId('occurrence');
  if (selectedEdge && !occurrence.disabled) {
    state.occurrenceBeforeBond = occurrence.value;
    occurrence.value = 'branched';
  } else if (!selectedEdge && occurrence.disabled) {
    occurrence.value = state.occurrenceBeforeBond;
    state.occurrenceBeforeBond = null;
  }
  occurrence.disabled = Boolean(selectedEdge);
  byId('map-selection').textContent = selectedEdge ? edgeName(selectedEdge)
    : selection?.code ? `${sugarFor(selection.code).name}${selection.number ? ` · residue ${selection.number}` : ''}` : 'All target sugars';
  const absent = selection?.code && !activeModel.residues.some(({ code }) => code === selection.code);
  byId('structure-note').textContent = absent
    ? `${selection.code} is absent from ${selectReference.value}. The PDB list is still filtered by ${selection.code}.`
    : selectedEdge ? 'Both residues in the selected bond are highlighted.' : 'The Fab trace shows the deposited reference complex.';
  drawGlycan();
}

function buildGlycan() {
  const graph = byId('glycan-controls');
  const layout = layouts[selectReference.value];
  graph.replaceChildren();
  function position(button, x, y) {
    button.type = 'button';
    button.style.left = `${x}%`;
    button.style.top = `${y}%`;
  }
  for (const { number, code } of [...activeModel.residues].sort((a, b) => layout[a.number][0] - layout[b.number][0])) {
    const sugar = sugarFor(code);
    const button = add(graph, 'button', '', 'glycan-node');
    position(button, ...layout[number]);
    button.dataset.sugar = code;
    button.dataset.residue = number;
    button.style.setProperty('--node-color', sugar.color);
    button.setAttribute('aria-label', `${sugar.name}, residue ${number}`);
    add(button, 'span', String(number), 'glycan-shape');
    add(button, 'span', sugar.short, 'glycan-name');
    button.addEventListener('click', () => filterSugar(code, number));
  }
  for (const edge of referenceEdges[selectReference.value]) {
    const [a, b] = [layout[edge.from], layout[edge.to]];
    const button = add(graph, 'button', edge.label, 'glycan-bond');
    position(button, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    button.dataset.bond = edgeId(edge);
    button.setAttribute('aria-label', `${edgeName(edge)}, bond from residue ${edge.from} to residue ${edge.to}`);
    button.addEventListener('click', () => setSelection({ id: edgeId(edge), edge }));
  }
}

function drawGlycan() {
  const canvas = byId('glycan-lines');
  const { clientWidth: width, clientHeight: height } = canvas;
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const pen = canvas.getContext('2d');
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  pen.lineCap = 'round';
  const layout = layouts[selectReference.value];
  const edges = referenceEdges[selectReference.value];
  const point = (number) => [width * layout[number][0] / 100, height * layout[number][1] / 100];
  function line(edge, color, thickness) {
    pen.beginPath();
    pen.moveTo(...point(edge.from));
    pen.lineTo(...point(edge.to));
    pen.strokeStyle = color;
    pen.lineWidth = thickness;
    pen.stroke();
  }
  if (state.selection?.edge) {
    const edge = state.selection.edge;
    const [x1, y1] = point(edge.from);
    const [x2, y2] = point(edge.to);
    const span = Math.hypot(x2 - x1, y2 - y1);
    line(edge, '#dcf0ea', 48);
    pen.save();
    pen.translate(x1, y1);
    pen.rotate(Math.atan2(y2 - y1, x2 - x1));
    pen.strokeStyle = '#549784';
    pen.lineWidth = 1.6;
    for (const [x, inward] of [[-25, 6], [span + 25, -6]]) {
      pen.beginPath();
      pen.moveTo(x + inward, -20);
      pen.lineTo(x, -20);
      pen.lineTo(x, 20);
      pen.lineTo(x + inward, 20);
      pen.stroke();
    }
    pen.restore();
  }
  for (const edge of edges) {
    const selected = edgeId(edge) === state.selection?.id;
    line(edge, selected ? '#176753' : '#77a0b1', selected ? 3.5 : 2);
  }
}

function loadReference() {
  activeModel = references[selectReference.value];
  if (state.selection?.number || state.selection?.edge) state.selection = null;
  state.page = 0;
  buildGlycan();
  showReference();
  byId('markers').replaceChildren();
  markerButtons = activeModel.residues.map(({ code, number }, index) => {
    const sugar = sugars.find((value) => value.code === code);
    const button = add(byId('markers'), 'button', `${sugar.short} ${number}`, 'marker');
    button.type = 'button';
    button.dataset.sugar = code;
    button.dataset.residue = number;
    button.style.setProperty('--sugar', sugar.color);
    button.setAttribute('aria-label', `${sugar.name}, residue ${number}. Filter matching entries.`);
    button.addEventListener('click', () => filterSugar(code, number));
    const points = activeModel.atoms.filter((atom) => atom[0] === index);
    const center = [2, 3, 4].map((axis) => points.reduce((sum, atom) => sum + atom[axis], 0) / points.length);
    return { button, center, color: sugar.color };
  });
  updateSelection();
  renderResults();
  resetView();
}

function labelPoint(point, index, width, height, used) {
  const preferred = (point.x > width * 0.5 ? 0 : Math.PI) + (index % 2 ? -0.58 : 0.58);
  for (const radius of [33, 49, 67, 85, 104, 124]) {
    for (const offset of [0, 0.63, -0.63, 1.26, -1.26, 1.89, -1.89, Math.PI]) {
      const angle = preferred + offset;
      const x = Math.min(width - 49, Math.max(49, point.x + Math.cos(angle) * radius));
      const y = Math.min(height - 52, Math.max(57, point.y + Math.sin(angle) * radius));
      if (used.every((other) => Math.abs(x - other.x) > 91 || Math.abs(y - other.y) > 33)) return { x, y };
    }
  }
  return { x: 55 + (index % 3) * 99, y: height - 53 - Math.floor(index / 3) * 32 };
}

function segment(a, b, color, thickness) {
  context.beginPath();
  context.moveTo(a.x, a.y);
  context.lineTo(b.x, b.y);
  context.lineWidth = thickness;
  context.strokeStyle = color;
  context.stroke();
}

function draw() {
  drawRequested = false;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height || !activeModel) return;
  viewport = { width, height };
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  context.lineCap = 'round';
  const scale = Math.min(width / 34, height / 28) * state.zoom;
  const cosX = Math.cos(state.rx), sinX = Math.sin(state.rx);
  const cosY = Math.cos(state.ry), sinY = Math.sin(state.ry);
  const showFab = byId('fab').checked;
  const fabButton = byId('fab-entry');
  fabButton.hidden = !showFab;
  function project(x, y, z) {
    const rotatedX = cosY * x + sinY * z;
    const depth = cosY * z - sinY * x;
    return {
      x: width / 2 + rotatedX * scale,
      y: height * (showFab ? 0.43 : 0.49) - (cosX * y - sinX * depth) * scale,
      z: sinX * y + cosX * depth,
    };
  }

  if (showFab) {
    for (const [chainIndex, chain] of activeModel.backbone.entries()) {
      let previous;
      for (const [index, x, y, z] of chain) {
        const point = project(x, y, z);
        if (previous && index === previous.index + 1) {
          const color = chainIndex ? 'rgba(148,178,204,.34)' : 'rgba(137,162,192,.47)';
          segment(previous.point, point, 'rgba(93,133,162,.10)', 6);
          segment(previous.point, point, color, 2.1);
        }
        previous = { index, point };
      }
    }
    const fabLabel = { x: 73, y: height - 62 };
    const fabPoints = activeModel.backbone.flat().map(([, x, y, z]) => project(x, y, z));
    const fabPoint = fabPoints.reduce((best, point) => {
      const distance = (candidate) => (candidate.x - (fabLabel.x + 32)) ** 2 + (candidate.y - (fabLabel.y - 22)) ** 2;
      return distance(point) < distance(best) ? point : best;
    });
    segment(fabPoint, fabLabel, 'rgba(171,201,224,.73)', 1);
    fabButton.style.left = `${fabLabel.x}px`;
    fabButton.style.top = `${fabLabel.y}px`;
  }

  const atoms = activeModel.atoms.map(([index, symbol, x, y, z]) => ({ ...project(x, y, z), index, symbol }));
  const objects = activeModel.bonds.map(([a, b]) => ({ a: atoms[a], b: atoms[b], z: (atoms[a].z + atoms[b].z) / 2 }));
  objects.push(...atoms);
  function atomColor(atom) {
    return sugars.find(({ code }) => code === activeModel.residues[atom.index].code).color;
  }
  for (const item of objects.sort((a, b) => a.z - b.z)) {
    if (item.a) {
      const middle = { x: (item.a.x + item.b.x) / 2, y: (item.a.y + item.b.y) / 2 };
      segment(item.a, item.b, '#101d24', 6.4);
      segment(item.a, middle, atomColor(item.a), 3.8);
      segment(middle, item.b, atomColor(item.b), 3.8);
    } else {
      const radius = Math.max(2.8, Math.min(item.symbol === 'O' ? 6.3 : 5.2, scale * 0.34));
      context.beginPath();
      context.arc(item.x, item.y, radius, 0, Math.PI * 2);
      context.fillStyle = item.symbol === 'O' ? '#ffe4d7' : atomColor(item);
      context.fill();
      context.strokeStyle = '#27333a';
      context.lineWidth = 0.9;
      context.stroke();
    }
  }

  const used = showFab ? [{ x: 73, y: height - 62 }] : [];
  for (const [index, marker] of markerButtons.entries()) {
    const point = project(...marker.center);
    const label = labelPoint(point, index, width, height, used);
    used.push(label);
    segment(point, label, `${marker.color}a0`, 1.1);
    marker.button.style.left = `${label.x}px`;
    marker.button.style.top = `${label.y}px`;
  }
}

function scheduleDraw() {
  if (drawRequested) return;
  drawRequested = true;
  requestAnimationFrame(draw);
}

function resetView() {
  Object.assign(state, { rx: -0.13, ry: 0.14, zoom: 1 });
  scheduleDraw();
}

function zoom(factor) {
  state.zoom = Math.max(0.55, Math.min(2.6, state.zoom * factor));
  scheduleDraw();
}

function updateViewedRows() {
  for (const button of document.querySelectorAll('button[data-entry]')) {
    button.setAttribute('aria-pressed', String(button.dataset.entry === state.viewedEntry));
  }
}

function showReference() {
  state.viewedEntry = null;
  byId('pdb-viewer').hidden = true;
  byId('pdb-viewer').removeAttribute('src');
  byId('stage').hidden = false;
  byId('structure-note').hidden = false;
  byId('external-structure').hidden = true;
  byId('pdb-metadata').hidden = true;
  byId('back-to-reference').hidden = true;
  byId('structure-title').textContent = 'Reference structure';
  byId('reference-caption').textContent = `${selectReference.value} · Fab A194-01 · ${activeModel.residues.length} sugars`;
  updateViewedRows();
  scheduleDraw();
}

function showEntry(entry, showDetails = false, linkageKey = state.selection?.edge?.key) {
  const [id, , , , title] = entry;
  state.viewedEntry = id;
  byId('structure-title').textContent = `PDB structure ${id}`;
  byId('reference-caption').textContent = title;
  byId('stage').hidden = true;
  byId('structure-note').hidden = true;
  byId('external-structure').hidden = false;
  byId('back-to-reference').hidden = false;
  byId('pdb-viewer').hidden = false;
  const selection = state.selection;
  const url = new URL('structure-viewer.html', window.location.href);
  url.search = new URLSearchParams({ pdb: id });
  url.hash = '';
  if (linkageKey) {
    url.searchParams.set('bond', linkageKey);
    if (selection?.edge?.key === linkageKey && id === selectReference.value) {
      url.searchParams.set('refPair', `${selection.edge.from},${selection.edge.to}`);
    }
  } else if (selection?.code) {
    url.searchParams.set('sugar', selection.code);
  }
  if (byId('pdb-viewer').src !== url.href) byId('pdb-viewer').src = url.href;
  byId('external-structure-link').href = `https://www.rcsb.org/3d-view/${encodeURIComponent(id)}`;
  renderEntryDetails(entry, linkageKey);
  byId('pdb-metadata').hidden = false;
  byId('pdb-metadata').open = showDetails;
  updateViewedRows();
  const panel = byId('structure-panel');
  const { top } = panel.getBoundingClientRect();
  if (top < -24 || top > window.innerHeight - 240) {
    panel.scrollIntoView({ block: 'start' });
  }
}

function renderEntryDetails(entry, linkageKey) {
  const [id, category, antibody, modes, , proteinNames, ec, evidence] = entry;
  const details = byId('entry-details');
  details.replaceChildren();
  add(details, 'p', `${classes[category]}${antibody ? ' · Antibody or antibody fragment named' : ''}`);
  if (id in references) add(details, 'p', 'Deposited complex of Fab A194-01 and the reference oligosaccharide.');
  if (linkageKey) {
    const score = linkageScores[linkageKey][id];
    const name = linkageNames.get(linkageKey);
    if (score?.n) {
      const range = score.n > 1 ? ` · range ${formatArea.format(score.min)}–${formatArea.format(score.max)} Å²` : '';
      const excluded = score.excluded ? ` ${score.excluded} incomplete ${score.excluded === 1 ? 'copy was' : 'copies were'} excluded.` : '';
      add(details, 'p', `${name} · median ΔSASA ${formatArea.format(score.median)} Å² across ${score.n} complete ${score.n === 1 ? 'copy' : 'copies'}${range}.${excluded}`);
    } else {
      add(details, 'p', `${name} · ΔSASA unavailable for this entry.`);
    }
  }
  const found = add(details, 'ul');
  for (const [i, sugar] of sugars.entries()) {
    if (modes[i]) add(found, 'li', `${sugar.name} (${sugar.code}) · ${occurrenceLabels[modes[i]]}`);
  }
  if (proteinNames) add(details, 'p', `Protein entities · ${proteinNames}`);
  if (ec) add(details, 'p', `EC annotations · ${ec}`);
  if (evidence) add(details, 'p', `Classification match · ${evidence}`);
  const link = add(details, 'a', 'PDB entry metadata');
  link.href = `https://www.rcsb.org/structure/${encodeURIComponent(id)}`;
  link.target = '_blank';
  link.rel = 'noopener';
}

function renderResults() {
  const selection = state.selection;
  const index = sugars.findIndex(({ code }) => code === selection?.code);
  const bond = selection?.edge;
  const overview = !selection && !state.showAll;
  const ranked = overview || Boolean(bond);
  const rankingFor = (id) => bond ? { key: bond.key, measurement: linkageScores[bond.key][id] }
    : overview ? bestLinkageByEntry.get(id) : undefined;
  const occurrence = byId('occurrence').value;
  const category = byId('classification').value;
  const query = byId('query').value.trim().toLowerCase();
  function matches(mode) {
    if (occurrence === 'standalone') return Boolean(mode & 1);
    if (occurrence === 'branched') return Boolean(mode & 2);
    if (occurrence === 'both') return mode === 3;
    return Boolean(mode);
  }
  const filtered = entriesSorted.filter(([id, entryClass, , modes]) =>
    (category === 'all' || category === entryClass) &&
    (!overview || bestLinkageByEntry.has(id)) &&
    (bond ? bondEntries[bond.key].includes(id) : index < 0 ? modes.some(matches) : matches(modes[index])) &&
    (!query || searchTexts.get(id).includes(query)));
  if (ranked) {
    const scoreFor = (entry) => rankingFor(entry[0])?.measurement?.median ?? -1;
    filtered.sort((a, b) => scoreFor(b) - scoreFor(a) || a[0].localeCompare(b[0]));
  }
  byId('sasa-method').hidden = !ranked;
  byId('overview-method').hidden = !overview;
  byId('sasa-column-heading').hidden = !ranked;
  byId('results-title').textContent = overview ? 'SASA-ranked PDB entries' : 'Matching PDB entries';
  byId('results-scope').hidden = Boolean(selection);
  byId('results-scope').textContent = overview ? 'All sugar occurrences' : 'SASA rankings';
  const visiblePageSize = ranked ? Math.max(pageSize, filtered.length) : pageSize;
  const pages = Math.max(1, Math.ceil(filtered.length / visiblePageSize));
  state.page = Math.min(pages - 1, Math.max(0, state.page));
  const list = byId('results-list');
  list.replaceChildren();
  for (const [indexOnPage, entry] of filtered.slice(state.page * visiblePageSize, (state.page + 1) * visiblePageSize).entries()) {
    const [id, category, antibody, modes, title] = entry;
    const row = add(list, 'div', '', 'result');
    row.classList.toggle('ranked-result', ranked);
    const button = add(row, 'button', '', 'result-open');
    button.type = 'button';
    button.dataset.entry = id;
    button.setAttribute('aria-pressed', String(state.viewedEntry === id));
    add(button, 'span', id, 'pdb-id');
    const info = add(button, 'span');
    add(info, 'span', title || 'PDB entry', 'result-title');
    const occurrences = index >= 0 ? occurrenceLabels[modes[index]] : sugars.filter((_, i) => modes[i]).map(({ code }) => code).join(', ');
    const role = id in references ? 'Reference Fab' : antibody && category === 'incidental' ? 'Antibody named' : classes[category];
    const ranking = rankingFor(id);
    add(info, 'span', overview ? `${role} · ${linkageNames.get(ranking.key)}` : bond ? role : `${role} · ${occurrences}`, 'result-meta');
    button.addEventListener('click', () => showEntry(entry, false, ranking?.key));
    const details = add(row, 'button', ranked ? '' : 'Details', ranked ? 'result-action sasa-column' : 'result-action');
    details.type = 'button';
    details.addEventListener('click', () => showEntry(entry, true, ranking?.key));
    const measurement = ranking?.measurement;
    if (measurement?.n) {
      const rank = state.page * visiblePageSize + indexOnPage + 1;
      const area = `${formatArea.format(measurement.median)} Å²`;
      add(details, 'span', `#${rank}`, 'sasa-rank');
      add(details, 'strong', area, 'sasa-score');
      details.setAttribute('aria-label', `Details for ${id}, rank ${rank}, ΔSASA ${area}`);
    } else {
      if (ranked) add(details, 'span', 'Unscored', 'sasa-rank');
      details.setAttribute('aria-label', `Details for ${id}${ranked ? ', ΔSASA unavailable' : ''}`);
    }
  }
  if (!filtered.length) add(list, 'p', 'No entries match these filters.', 'empty');
  const total = `${format.format(filtered.length)} ${filtered.length === 1 ? 'entry' : 'entries'}`;
  byId('map-count').textContent = `· ${total}`;
  byId('count').textContent = total + (bond ? ` · ${edgeName(bond)}` : index >= 0 ? ` · ${sugars[index].name}` : '');
  byId('page-label').textContent = `Page ${format.format(state.page + 1)} of ${format.format(pages)}`;
  byId('pagination').hidden = pages === 1;
  byId('previous').disabled = state.page === 0;
  byId('next').disabled = state.page + 1 >= pages;
}

for (const [index, sugar] of sugars.entries()) {
  const button = add(byId('sugars'), 'button', '', 'sugar');
  button.type = 'button';
  button.dataset.sugar = sugar.code;
  button.style.setProperty('--sugar', sugar.color);
  const image = add(button, 'img', '', 'sugar-diagram');
  image.src = `${sugar.code}.png`;
  image.alt = '';
  const info = add(button, 'span', '', 'sugar-info');
  const code = add(info, 'span', '', 'sugar-code');
  add(code, 'span', '', 'dot').setAttribute('aria-hidden', 'true');
  add(code, 'span', sugar.code);
  add(info, 'strong', sugar.name, 'sugar-name');
  add(info, 'span', `${format.format(sugarCounts[index])} PDB entries`, 'sugar-count');
  button.setAttribute('aria-label', `${sugar.name} (${sugar.code}), ${format.format(sugarCounts[index])} PDB entries`);
  button.addEventListener('click', () => filterSugar(sugar.code));
}
byId('clear').addEventListener('click', () => setSelection(null));
byId('results-scope').addEventListener('click', () => {
  state.showAll = !state.showAll;
  state.page = 0;
  renderResults();
});
byId('back-to-reference').addEventListener('click', showReference);
selectReference.addEventListener('change', loadReference);
byId('fab').addEventListener('change', scheduleDraw);
byId('fab-entry').addEventListener('click', () => showEntry(entries.find(([id]) => id === selectReference.value), true));
byId('zoom-in').addEventListener('click', () => zoom(1.18));
byId('zoom-out').addEventListener('click', () => zoom(1 / 1.18));
byId('reset').addEventListener('click', resetView);
for (const id of ['query', 'occurrence', 'classification']) {
  byId(id).addEventListener(id === 'query' ? 'input' : 'change', () => { state.page = 0; renderResults(); });
}
byId('previous').addEventListener('click', () => { state.page -= 1; renderResults(); });
byId('next').addEventListener('click', () => { state.page += 1; renderResults(); });

canvas.addEventListener('pointerdown', (event) => {
  drag = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (!drag) return;
  state.ry += (event.clientX - drag.x) / Math.max(90, viewport.width / 4);
  state.rx += (event.clientY - drag.y) / Math.max(90, viewport.height / 4);
  drag = { x: event.clientX, y: event.clientY };
  scheduleDraw();
});
canvas.addEventListener('lostpointercapture', () => { drag = null; });
canvas.addEventListener('keydown', (event) => {
  const movement = { ArrowLeft: [0, -0.14], ArrowRight: [0, 0.14], ArrowUp: [-0.14, 0], ArrowDown: [0.14, 0] }[event.key];
  if (!movement) return;
  event.preventDefault();
  state.rx += movement[0];
  state.ry += movement[1];
  scheduleDraw();
});
new ResizeObserver(scheduleDraw).observe(byId('stage'));
new ResizeObserver(drawGlycan).observe(byId('glycan-map'));
loadReference();
