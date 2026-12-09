const params = new URLSearchParams(location.search);
const pdbId = (params.get('pdb') || '').toUpperCase();
const bond = params.get('bond');
const component = params.get('sugar');
const copies = window.linkageSites?.[pdbId]?.[bond] ?? [];
const status = document.getElementById('selection-status');
const copySelect = document.getElementById('site-copy');
const legend = document.getElementById('selection-legend');
const names = { BXX: 'β-Araf', BXY: 'α-Araf', MAN: 'α-Manp' };
const colors = ['#ffcc5b', '#72e7ec'];

function residueLabel({ component, seq, bondAtom }) {
  return `${names[component]} ${seq} (${bondAtom})`;
}

function copyLabel(copy) {
  const sites = copy.residues.map(({ component, seq }) => `${names[component]} ${seq}`).join(' + ');
  return `Chain ${copy.chain} · ${sites}${copy.area === null ? ' · incomplete' : ''}`;
}

function makeTarget(residue, chain) {
  return { struct_asym_id: chain, auth_seq_id: residue.seq, label_comp_id: residue.component };
}

function found(viewer, target) {
  const loci = viewer.getLociForParams([target]);
  return loci.kind === 'element-loci' && loci.elements.length > 0;
}

async function colorTargets(viewer, targets) {
  await viewer.visual.select({
    data: targets.map((target, index) => ({
      ...target, color: colors[index], representation: 'ball-and-stick', representationColor: colors[index],
    })),
    nonSelectedColor: '#667e8d',
  });
  await viewer.visual.focus(targets);
}

async function highlightCopy(viewer) {
  const copy = copies[Number(copySelect.value)];
  const targets = copy.residues.map((residue) => makeTarget(residue, copy.chain));
  if (targets.some((target, i) => !found(viewer, { ...target, atoms: [copy.residues[i].bondAtom] }))) {
    throw new Error(`Selected linkage atoms were not located in deposited chain ${copy.chain}.`);
  }
  await colorTargets(viewer, targets);
  document.getElementById('donor').textContent = `Donor · ${residueLabel(copy.residues[0])}`;
  document.getElementById('acceptor').textContent = `Acceptor · ${residueLabel(copy.residues[1])}`;
  legend.hidden = false;
  status.textContent = `Highlighted in deposited chain ${copy.chain}${copy.area === null ? ' · partial coordinates' : ` · this copy ΔSASA ${copy.area.toFixed(1)} Å²`}`;
}

async function init() {
  if (!/^(?:[0-9][A-Z0-9]{3}|PDB_[A-Z0-9]{8})$/.test(pdbId)) throw new Error('No valid PDB entry was selected.');
  if (!window.PDBeMolstarPlugin) throw new Error('The molecular viewer could not load.');
  if (copies.length) {
    document.getElementById('site-controls').hidden = false;
    copies.forEach((copy, index) => copySelect.add(new Option(copyLabel(copy), String(index))));
    const pair = params.get('refPair');
    if (pair) {
      const fromReference = copies.findIndex((copy) => copy.chain === 'K' && copy.residues.map(({ number }) => number).join(',') === pair);
      if (fromReference >= 0) copySelect.value = String(fromReference);
    }
  }
  const viewer = new window.PDBeMolstarPlugin();
  const loaded = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('The deposited structure did not load in time.')), 45000);
    const subscription = viewer.events.loadComplete.subscribe((success) => {
      clearTimeout(timeout);
      subscription.unsubscribe();
      if (success) resolve();
      else reject(new Error('The deposited structure could not load.'));
    });
  });
  const modelUrl = new URL(`https://models.rcsb.org/v1/${encodeURIComponent(pdbId)}/full`);
  modelUrl.searchParams.set('encoding', 'bcif');
  await Promise.all([loaded, viewer.render(document.getElementById('viewer'), {
    customData: { url: modelUrl.href, format: 'cif', binary: true },
    bgColor: '#111f28', hideControls: true, sequencePanel: false, pdbeLink: false,
    hideStructure: ['water', 'carbs'], lighting: 'matte', loadMaps: false,
  })]);
  if (copies.length) {
    const selectCopy = async () => {
      copySelect.disabled = true;
      legend.hidden = true;
      status.textContent = 'Locating the selected linkage…';
      try {
        await highlightCopy(viewer);
      } catch (error) {
        status.textContent = error.message;
      } finally {
        copySelect.disabled = false;
      }
    };
    copySelect.addEventListener('change', selectCopy);
    await selectCopy();
  } else if (bond) {
    status.textContent = 'No modeled residue pair is available to highlight for this linkage.';
  } else if (Object.hasOwn(names, component)) {
    const target = { label_comp_id: component };
    if (!found(viewer, target)) throw new Error('No modeled copy of the selected sugar was found.');
    await colorTargets(viewer, [target]);
    status.textContent = `Highlighted ${names[component]} (${component}) · all modeled copies`;
  } else {
    status.textContent = 'Deposited structure';
  }
}

init().catch((error) => { status.textContent = error.message; });
