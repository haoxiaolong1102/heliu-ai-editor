import { parse } from 'acorn';

const cache = new Map();
const keysOf = node => node?.params?.[0]?.type === 'ObjectPattern'
  ? node.params[0].properties.map(prop => prop.key?.name ?? prop.key?.value) : [];
function nodesOf(root) {
  const nodes = [];
  function visit(node) {
    if (!node?.type) return;
    nodes.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value?.type) visit(value);
    }
  }
  visit(root); return nodes;
}
function only(nodes, predicate, label) {
  const matches = nodes.filter(predicate);
  if (matches.length !== 1) throw new Error(`Pinned Studio ${label} contract changed (${matches.length})`);
  return matches[0];
}
const property = (node, name) => node.properties?.find(prop => (prop.key?.name ?? prop.key?.value) === name);
const binding = prop => prop.value.type === 'AssignmentPattern' ? prop.value.left.name : prop.value.name;

// Customize the pinned, shipped Studio components in memory. Structural matches
// fail closed on version drift; project files and the installed package stay untouched.
export function productStudioBundle(source) {
  if (cache.has(source)) return cache.get(source);
  const nodes = nodesOf(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }));
  const component = (...keys) => only(nodes, node => ['FunctionDeclaration', 'FunctionExpression'].includes(node.type)
    && keys.every(key => keysOf(node).includes(key)), keys.join('/'));
  const toolbar = component('domEditSession', 'showKeyframes', 'rightActions');
  const left = component('lintFindingCount', 'onAddAssetToTimeline');
  const header = component('captureFrameHref', 'inspectorPanelActive');
  const track = component('lanesId', 'trackElements', 'contentOrigin');
  const pane = component('timelineOverlay', 'onDeleteElement', 'onRangeSelect');
  const shell = component('panels', 'handleFreezeFrame', 'handleTimelineElementDeleteOnly');
  const body = component('captionEditMode', 'previewOverlay', 'onDeleteElement');
  const partNodes = nodesOf;
  const react = partNodes(toolbar).find(node => node.type === 'MemberExpression' && node.property.name === 'useEffect').object.name;
  const jsx = partNodes(toolbar).find(node => node.type === 'MemberExpression' && ['jsx', 'jsxs'].includes(node.property.name)).object.name;
  const player = partNodes(toolbar).find(node => node.type === 'CallExpression' && node.callee.type === 'Identifier'
    && source.slice(node.start, node.end).includes('.timelineSnapEnabled')).callee.name;
  const contextCall = (node, key) => only(partNodes(node), item => item.type === 'VariableDeclarator'
    && item.id.type === 'ObjectPattern' && property(item.id, key) && item.init?.type === 'CallExpression', `${key} context`).init.callee.name;
  const shellContext = contextCall(left, 'waitForPendingDomEditSaves');
  const filesContext = contextCall(left, 'handleContentChange');
  const timelineContext = contextCall(pane, 'onResizeElements');
  const dock = only(partNodes(body), node => node.type === 'MemberExpression' && node.property.name === 'Root', 'Dock.Root').object.name;
  const dockStore = partNodes(left).find(node => node.type === 'MemberExpression' && node.property.name === 'getState').object.name;
  const linked = only(nodes, node => node.type === 'VariableDeclarator' && node.init?.type === 'CallExpression'
    && node.init.arguments.some(argument => partNodes(argument).some(child => child.type === 'ObjectExpression'
      && property(child, 'setLinkedSelection') && property(child, 'syncIndicatorsVisible'))), 'linked selection store').id.name;
  const tooltip = component('label','children','delay','side');
  const bridge = `{React:${react},jsx:${jsx},Tooltip:${tooltip.id.name},player:${player},dock:${dockStore},linked:${linked},shell:${shellContext},files:${filesContext},timeline:${timelineContext}}`;
  const edits = [];
  // The Studio motion builder registers its own timeline inside the manual-edit
  // hook. Running that hook again from the registry setter recursively rebuilds it.
  const motionRegistrySetter = only(nodes, node => node.type === 'Property' && node.method
    && node.key.name === 'set' && node.value.params.length === 3
    && partNodes(node.value).some(child => child.type === 'MemberExpression'
      && child.property.name === '__hfStudioManualEditsApply'), 'motion registry setter').value;
  const [motionRegistry, motionKey, motionValue] = motionRegistrySetter.params.map(param => param.name);
  edits.push({ start: motionRegistrySetter.body.start + 1, end: motionRegistrySetter.body.start + 1,
    text: `if(${motionKey}==="studio-motion"){${motionRegistry}[${motionKey}]=${motionValue};return true;}` });
  // The native session transport prefixes browser media URLs. Normalize those
  // identities before Studio derives thumbnail/waveform paths from them; the
  // request transport continues to enforce the exact session capability.
  const mediaURL = only(nodes, node => node.type === 'FunctionDeclaration' && node.params.length === 3
    && partNodes(node).some(child => child.type === 'Literal' && child.value === '/preview/')
    && partNodes(node).some(child => child.type === 'MemberExpression' && child.property.name === 'origin')
    && source.slice(node.start, node.end).includes('data:|blob:'), 'media URL normalizer');
  const sourceURL = mediaURL.params[0].name;
  edits.push({ start: mediaURL.body.start + 1, end: mediaURL.body.start + 1,
    text: `${sourceURL}=window.__BeeftvEditor.normalizeMediaSource(${sourceURL});` });
  function replace(node, text) { edits.push({ start: node.start, end: node.end, text }); }
  const videoPreview = only(nodes, node => node.type === 'FunctionDeclaration' && node.async
    && node.params.length === 3 && source.slice(node.start, node.end).includes('.CanvasSink(')
    && source.slice(node.start, node.end).includes('.getPrimaryVideoTrack('), 'video preview decoder');
  const nativeVideoPreview = source.slice(videoPreview.start, videoPreview.end).replace(/^async function\s+[\w$]+\(/, 'async function(');
  replace(videoPreview, `async function ${videoPreview.id.name}(...args){if(window.__BeeftvEditor?.serverVideoPreview&&!args[1]?.aborted){try{const fast=await window.__BeeftvEditor.serverVideoPreview(args[0],args[1],args[2]);if(fast)return fast}catch(error){if(args[1]?.aborted)throw error}}try{return await (${nativeVideoPreview})(...args)}catch(error){if(args[1]?.aborted)throw error;return window.__BeeftvEditor.nativeVideoPreview(args[0],args[1],args[2])}}`);
  function wrap(node, name, extra = '') {
    const native = source.slice(node.start, node.end).replace(/^function\s+[\w$]+\(/, 'function(');
    const expression = `function ${node.id?.name || `__bf${name}`}(props){return ${jsx}.jsx(window.__BeeftvEditor.${name},{...props,bridge:${bridge},native:${native}${extra}})}`;
    replace(node, expression);
  }
  wrap(toolbar, 'Toolbar');
  wrap(track, 'TrackHeader');
  wrap(header, 'Header');
  wrap(component('clipboardCopied', 'onCopyElementInfo', 'displayX', 'onSetAttributeQuiet'), 'Inspector');
  wrap(component('name', 'meta', 'elementKind', 'onClear', 'copied'), 'SelectionHeader');
  wrap(only(nodes, node => ['FunctionDeclaration', 'FunctionExpression'].includes(node.type)
    && keysOf(node).length === 4 && ['onAskAgent','recordingState','recordingDuration','onToggleRecording'].every(key => keysOf(node).includes(key)), 'inspector footer'), 'InspectorFooter');
  const emptySelection = only(nodes, node => node.type === 'FunctionDeclaration' && node.params.length === 0
    && partNodes(node).some(child => child.type === 'Literal' && child.value === 'Record a gesture'), 'empty selection');
  replace(emptySelection, `function ${emptySelection.id.name}(){return ${jsx}.jsx(window.__BeeftvEditor.EmptySelection,{bridge:${bridge}})}`);
  replace(left, `function(props){return ${jsx}.jsx(${dock}.Panel,{id:"assets",children:${jsx}.jsx(window.__BeeftvEditor.Library,{...props,bridge:${bridge}})})}`);
  // The original providers keep timing-basis handling and all write/history logic.
  const actions = shell.params[0].properties.filter(prop => prop.key?.name?.startsWith('handle') || ['onCopyClip','onPasteClip','onDuplicateClip','canPasteClip'].includes(prop.key?.name));
  edits.push({ start: shell.body.start + 1, end: shell.body.start + 1,
    text: `window.__BeeftvEditor.actions={${actions.map(prop => `${prop.key.name}:${binding(prop)}`).join(',')}};` });
  const rootCall = only(partNodes(body), node => node.type === 'CallExpression' && node.arguments[0]?.type === 'MemberExpression'
    && node.arguments[0].property.name === 'Root', 'Dock root props');
  const rootProps = rootCall.arguments[1];
  edits.push({ start: rootProps.start + 1, end: rootProps.start + 1,
    text: 'panels:["preview","timeline","assets","design","renders"],storageKey:"beeftv-edit-layout-v2",' });
  const sideWidths = only(nodes, node => node.type === 'FunctionDeclaration' && node.params.length === 1
    && [384, 424, .257, .284].every(value => partNodes(node).some(part => part.type === 'Literal' && part.value === value)), 'dock side widths');
  const sideWidthOverrides = new Map([[384, 298], [424, 304], [.257, .235], [.284, .246]]);
  for (const node of partNodes(sideWidths)) {
    if (node.type === 'Literal' && sideWidthOverrides.has(node.value)) replace(node, String(sideWidthOverrides.get(node.value)));
  }
  // Restrict default tabs and windows to the creator's workflow.
  for (const node of nodes) {
    if (node.type === 'ArrayExpression') {
      const values = node.elements.map(item => item?.value).join(',');
      if (values === 'compositions,assets,code,catalog') replace(node, '["assets"]');
      if (values === 'design,layers,renders,variables') replace(node, '["design"]');
    }
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.property.name === 'push'
      && node.arguments[0]?.type === 'ObjectExpression' && property(node.arguments[0], 'id')?.value.value === 'motion') replace(node, 'void 0');
  }
  const editGate = only(nodes, node => node.type === 'FunctionDeclaration' && node.params.length === 2
    && source.slice(node.start, node.end).match(/for\(const [\w$]+ of [\w$]+\)/)
    && source.slice(node.start, node.end).includes('.reason') && source.slice(node.start, node.end).includes('return null'), 'timeline edit gate');
  edits.push({ start: editGate.body.start + 1, end: editGate.body.start + 1,
    text: `if(${editGate.params[1].name}.some(window.__BeeftvEditor.isLocked))return "轨道已锁定，请先解锁";` });
  // Track-height math drives hit testing as well as drawing. Change the actual
  // shared constant, then refresh the element-derived layout when the user adjusts it.
  const heightNames = partNodes(track).filter(node => node.type === 'Property' && node.key.name === 'height'
    && node.value.type === 'Identifier').map(node => node.value.name);
  const height = only(nodes, node => node.type === 'VariableDeclarator' && node.init?.value === 48
    && heightNames.includes(node.id.name), 'track height');
  replace(height.init, '72');
  const heightDeclaration = nodes.find(node => node.type === 'VariableDeclaration' && node.declarations.includes(height));
  if (heightDeclaration.kind === 'const') edits.push({ start: heightDeclaration.start, end: heightDeclaration.start + 5, text: 'let' });
  const originReturn = only(nodes, node => node.type === 'ReturnStatement' && node.argument?.type === 'ObjectExpression'
    && node.argument.properties.length === 2 && property(node.argument,'labelMode') && property(node.argument,'contentOrigin'), 'track origin');
  const originFunction = nodes.find(node => node.type === 'FunctionDeclaration' && node.start < originReturn.start && node.end > originReturn.end);
  const originName = property(originReturn.argument,'contentOrigin').value.name;
  const originExpression = only(partNodes(originFunction), node => node.type === 'VariableDeclarator' && node.id.name === originName, 'origin expression').init;
  const padNames = [originExpression.alternate.left.name, originExpression.alternate.right.name];
  const gutterPad = only(nodes, node => node.type === 'VariableDeclarator' && node.init?.value === 48 && padNames.includes(node.id.name), 'track gutter pad');
  replace(gutterPad.init, '108');
  // Native identity and insertion topology remain sparse even when the viewer
  // hides their unoccupied rows.
  const zonePacking = only(nodes, node => node.type === 'FunctionDeclaration' && node.params.length === 3
    && partNodes(node).some(child => child.type === 'ForOfStatement'
      && child.left.declarations?.[0]?.id.type === 'Identifier'
      && partNodes(child.body).some(item => item.type === 'AssignmentExpression' && item.operator === '+='
        && item.right.type === 'CallExpression' && item.right.arguments.length === 3))
    && partNodes(node).some(child => child.type === 'MemberExpression' && child.property.name === 'track'), 'zone lane packing');
  const packLoop = only(partNodes(zonePacking), node => node.type === 'ForOfStatement'
    && partNodes(node.body).some(child => child.type === 'AssignmentExpression' && child.operator === '+='
      && child.right.type === 'CallExpression' && child.right.arguments.length === 3), 'zone packing loop');
  const packUpdate = partNodes(packLoop.body).find(node => node.type === 'AssignmentExpression' && node.operator === '+=');
  const packMap = partNodes(packLoop.right).find(node => node.type === 'MemberExpression' && node.property.name === 'keys').object.name;
  edits.push({start:packLoop.start,end:packLoop.start,text:`const __bfTrackBase=Math.min(${zonePacking.params[1].name},...${packMap}.keys());`});
  replace(packLoop.body,`{${packUpdate.left.name}=Math.max(${packUpdate.left.name},${packLoop.left.declarations[0].id.name}-__bfTrackBase);${source.slice(packLoop.body.start,packLoop.body.end)}}`);
  const insertLayout = only(nodes, node => node.type === 'FunctionDeclaration' && node.params.length === 5
    && partNodes(node).some(child => child.type === 'ReturnStatement' && child.argument?.type === 'ObjectExpression'
      && ['normalized','targetTrack','writable'].every(key => property(child.argument,key))), 'track insertion layout');
  const insertNodes = partNodes(insertLayout);
  const ranks = only(insertNodes, node => node.type === 'AssignmentExpression' && node.right.type === 'NewExpression'
    && node.right.callee.name === 'Map' && node.right.arguments[0]?.type === 'CallExpression', 'insertion ranks');
  const order = ranks.right.arguments[0].callee.object.name;
  const target = only(insertNodes, node => node.type === 'VariableDeclarator' && node.init?.type === 'ConditionalExpression'
    && node.init.test.name === ranks.left.name && node.init.consequent.type === 'BinaryExpression', 'insertion target');
  const insertRow = target.init.consequent.left.name;
  const movedTrack = only(insertNodes, node => node.type === 'Property' && node.key.name === 'track'
    && node.value.name === target.id.name, 'inserted clip track');
  replace(movedTrack.value, insertRow);
  const peerTrack = only(insertNodes, node => node.type === 'VariableDeclarator' && node.init?.type === 'ConditionalExpression'
    && node.init.test.name === ranks.left.name && node.init.consequent.type === 'CallExpression', 'insertion peer track');
  const peer = peerTrack.init.alternate.object.name;
  replace(peerTrack.init, `(()=>{const rank=${order}.indexOf(${peer}.track);return rank<0?undefined:rank+(rank>=${insertRow}?1:0)})()`);
  const elements = insertLayout.params[4].name;
  const layoutReturn = insertNodes.find(node=>node.type==='ReturnStatement'&&node.argument?.type==='ObjectExpression'&&property(node.argument,'writable'));
  const writableFilter = insertNodes.find(node=>node.type==='VariableDeclarator'&&node.id.name===property(layoutReturn.argument,'writable').value.name).init;
  const zoneCheck = only(partNodes(writableFilter), node => node.type === 'BinaryExpression' && node.operator === '==='
    && node.left.type === 'CallExpression' && node.right.type === 'Identifier', 'insertion zone check');
  const writableZone = only(insertNodes, node => node.type === 'VariableDeclarator' && node.id.name === zoneCheck.right.name, 'insertion zone');
  const zone = writableZone.init.callee.name;
  const topologyDeclaration = insertNodes.find(node=>node.type==='VariableDeclaration'&&node.declarations.some(item=>item.id.name===order));
  const targetIntent = property(layoutReturn.argument,'targetTrack').value.name;
  edits.push({start:topologyDeclaration.end,end:topologyDeclaration.end,
    text:`{const all=${elements}.elements,audioBoundary=Math.max(-1,...all.filter(clip=>${zone}(clip)!=="audio").map(clip=>clip.track))+1;const empty=window.__BeeftvEditor.emptyTrackNumbers(all.map(clip=>clip.track));${order}=[...new Set([...${order},...empty.filter(track=>${writableZone.id.name}==="audio"?track>=audioBoundary:track<audioBoundary)])].sort((a,b)=>a-b);${insertRow}=${order}.filter(track=>track<${targetIntent}).length;}` });
  const displayTracks = only(nodes, node => node.type === 'FunctionDeclaration' && node.params.length === 2
    && partNodes(node).some(child => child.type === 'ReturnStatement' && child.argument?.type === 'ObjectExpression'
      && property(child.argument,'trackOrder') && child.argument.properties.some(prop=>prop.type==='SpreadElement')), 'display track rows');
  const rawTracks = only(partNodes(displayTracks), node => node.type === 'VariableDeclarator'
    && node.init?.type === 'CallExpression' && node.init.callee.property?.name === 'sort', 'ordered track rows');
  const trackMap = partNodes(rawTracks.init).find(node=>node.type==='MemberExpression'&&node.property.name==='entries').object.name;
  const rawDeclaration = partNodes(displayTracks).find(node=>node.type==='VariableDeclaration'&&node.declarations.includes(rawTracks));
  edits.push({start:rawDeclaration.start,end:rawDeclaration.start,
    text:`window.__BeeftvEditor.revealEmptyTrackRows(${trackMap});` });
  const externalChanges = component('drainPendingChanges', 'reloadSdkSession', 'onAcceptedPersistedFileChange');
  const fileChangeEffect = only(partNodes(externalChanges), node => node.type === 'CallExpression'
    && node.callee.property?.name === 'useEffect'
    && partNodes(node).some(child => child.type === 'Literal' && child.value === 'hf:file-change'), 'file change coordinator');
  const fileChangeBody = fileChangeEffect.arguments[0].body;
  const fileChangeReturn = only(fileChangeBody.body, node => node.type === 'ReturnStatement', 'file change subscription');
  const fileChangeCallback = only(partNodes(fileChangeBody), node => node.type === 'VariableDeclarator'
    && node.id.type === 'Identifier' && node.init?.type === 'ArrowFunctionExpression', 'file change callback').id.name;
  edits.push({ start: fileChangeReturn.start, end: fileChangeReturn.start,
    text: `window.__BeeftvEditor.notifyFileChange=${fileChangeCallback};` });
  // Use the asset's display name in the same native insertion that writes its media and timing.
  const assetInsert = only(nodes, node => node.type === 'CallExpression' && node.arguments[0]?.type === 'ObjectExpression'
    && ['id','hfId','assetPath','kind','start','duration','track','zIndex','hasAudio','geometry']
      .every(key => property(node.arguments[0], key)), 'timeline asset markup');
  const assetDropPlacement = only(nodes, node => node.type === 'CallExpression' && node.arguments[0]?.type === 'ObjectExpression'
    && ['source','elements','placed','placement','dropped'].every(key => property(node.arguments[0], key)), 'timeline asset placement');
  const assetPlacement = binding(property(assetDropPlacement.arguments[0], 'placement'));
  replace(assetInsert, `window.__BeeftvEditor.labelTimelineAudio(${source.slice(assetInsert.start, assetInsert.end)},${assetPlacement}?.label)`);
  const timelineDrops = nodes.filter(node => ['FunctionDeclaration', 'FunctionExpression'].includes(node.type)
    && ['scrollRef', 'rowGeometryRef', 'onAssetDrop', 'sessionEpoch'].every(key => keysOf(node).includes(key)));
  if (timelineDrops.length === 1) {
    const dropNode = timelineDrops[0];
    const dropProps = { properties: dropNode.params[0].properties };
    const scrollBinding = binding(property(dropProps, 'scrollRef'));
    const elementsProp = property(dropProps, 'elementsRef');
    const elementsBinding = elementsProp ? binding(elementsProp) : null;
    const onAssetDropBinding = binding(property(dropProps, 'onAssetDrop'));
    const dropParts = partNodes(dropNode);
    const resolveDecl = dropParts.find(item => item.type === 'VariableDeclarator' && item.id?.type === 'Identifier'
      && source.slice(item.start, item.end).includes('.rowHeights') && source.slice(item.start, item.end).includes('pixelsPerSecond:'));
    const stateDecls = dropParts.filter(item => item.type === 'VariableDeclarator' && item.id?.type === 'ArrayPattern' && item.id.elements.length === 2);
    const setDragOver = stateDecls[0]?.id.elements[1]?.name;
    const setPreview = stateDecls[1]?.id.elements[1]?.name;
    const retObj = node => node?.type === 'ObjectExpression' ? node
      : node?.type === 'SequenceExpression' && node.expressions.at(-1)?.type === 'ObjectExpression' ? node.expressions.at(-1) : null;
    const ret = dropParts.find(item => item.type === 'ReturnStatement' && retObj(item.argument)
      && property(retObj(item.argument), 'handleAssetDrop') && property(retObj(item.argument), 'clearDropPreview'));
    const clearName = ret ? property(retObj(ret.argument), 'clearDropPreview')?.value?.name : null;
    if (resolveDecl && clearName && setDragOver && setPreview && ret) {
      edits.push({ start: ret.start, end: ret.start,
        text: `window.__BeeftvEditor.timelineDrop={scrollRef:${scrollBinding},${elementsBinding ? `elements:()=>${elementsBinding}.current,` : ''}resolve:${resolveDecl.id.name},preview:(x,y)=>{${setDragOver}(true);const next=${resolveDecl.id.name}(x,y,true);${setPreview}(next);return next;},clear:${clearName},drop:(path,placement)=>${onAssetDropBinding}?.(path,placement)};` });
    }
  }
  // Remove the 48px preview pan overscroll so Fit mode (<=100%) stays completely still on mouse wheel.
  const panDecl = nodes.find(node => node.type === 'VariableDeclaration'
    && node.declarations.some(decl => decl.init?.type === 'Literal' && decl.init.value === '[data-preview-pan-surface="true"]'));
  const panOverscroll = panDecl?.declarations.find(decl => decl.init?.type === 'Literal' && decl.init.value === 48);
  if (panOverscroll) replace(panOverscroll.init, '0');
  // Do not stall compositionLoading for 10s waiting on deferred off-playhead <video>/<audio> clips.
  const mediaReadyPoll = nodes.find(node => node.type === 'FunctionDeclaration' && node.params.length === 2
    && source.slice(node.start, node.end).includes('querySelectorAll("video, audio")')
    && source.slice(node.start, node.end).includes('__hfLottie'));
  if (mediaReadyPoll) {
    replace(mediaReadyPoll, `function ${mediaReadyPoll.id.name}(iframe,fallback){try{const doc=iframe.contentDocument;if(!doc)return fallback;for(const media of doc.querySelectorAll("video, audio")){const start=Number(media.getAttribute("data-start")||0);if(start<=0.05&&media.preload!=="none"&&!media.hasAttribute("data-hf-deferred-src")&&!media.error&&media.networkState!==3&&media.readyState<1)return true;}return false;}catch{return false;}}`);
  }
  const globalBridge = `\nwindow.__BeeftvEditor.connect(${bridge},function(value){${height.id.name}=value;const state=${player}.getState();${player}.setState({elements:[...state.elements]});});\n`;
  let result = '', offset = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    if (edit.start < offset) continue;
    result += source.slice(offset, edit.start) + edit.text; offset = edit.end;
  }
  result += source.slice(offset) + globalBridge;
  parse(result, { ecmaVersion: 'latest', sourceType: 'module' });
  if (cache.size >= 2) cache.clear();
  cache.set(source, result); return result;
}
