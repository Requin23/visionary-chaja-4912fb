/* Community features for mbifê. Loaded after the main application. */
(() => {
  'use strict';

  const extra = {
    favoritesOnly: false,
    favorites: new Set(),
    favoritesOwner: '',
    galleryId: '',
    galleryIndex: 0,
    reply: null,
    lastReadAttempt: new Map(),
    lastTyping: 0,
    installPrompt: null,
    language: localStorage.getItem('mbifeLanguage') === 'en' ? 'en' : 'fr',
  };
  const $ = (selector) => document.querySelector(selector);
  const el = (tag, className, html = '') => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (html) node.innerHTML = html;
    return node;
  };
  const esc = (value) => escapeHtml(String(value ?? ''));
  const userKey = () => 'mbifeFavorites:' + (currentUser()?.id || 'guest');
  function loadFavorites() {
    const key = userKey();
    if (extra.favoritesOwner === key) return;
    extra.favorites = new Set(readStoredJson(key, []));
    extra.favoritesOwner = key;
  }
  loadFavorites();

  const originalNormalize = normalizeRemoteProfile;
  normalizeRemoteProfile = function(row, mine) {
    const profile = originalNormalize(row, mine);
    profile.gallery = [...new Set([row.photo_url, ...(Array.isArray(row.photo_urls) ? row.photo_urls : [])].filter(Boolean))].slice(0, 6);
    profile.answers = row.personality_answers || {};
    profile.hasVoiceIntro = Boolean(row.has_voice_intro || row.voice_intro_data);
    return profile;
  };

  const questions = [
    'Quel serait ton dimanche idéal ?',
    'Quelle activité te fait perdre la notion du temps ?',
    'Quelle qualité apprécies-tu chez quelqu’un ?',
  ];
  const originalFiltered = filteredProfiles;
  filteredProfiles = function() {
    loadFavorites();
    let list = originalFiltered();
    if (extra.favoritesOnly) list = list.filter((profile) => extra.favorites.has(profile.id));
    return [...list].sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name)));
  };

  const discover = $('#discoverPanel');
  const deck = discover?.querySelector('.deck-area');
  const tools = el('div', 'experience-discover-tools');
  tools.innerHTML = '<button class="ghost-button" type="button" data-experience="favorites">♡ Favoris</button>' +
    '<button class="ghost-button" type="button" data-experience="daily">Suggestion du jour</button>';
  deck?.prepend(tools);
  const suggestion = el('div', 'experience-suggestion');
  suggestion.hidden = true;
  tools?.after(suggestion);

  const originalRenderProfile = renderProfile;
  renderProfile = function() {
    originalRenderProfile();
    const profile = currentProfile();
    const favButton = tools.querySelector('[data-experience="favorites"]');
    favButton.textContent = extra.favoritesOnly ? 'Tous les profils' : '♡ Favoris';
    favButton.setAttribute('aria-pressed', String(extra.favoritesOnly));
    if (!profile || !profileCard) return;
    if (extra.galleryId !== profile.id) {
      extra.galleryId = profile.id;
      extra.galleryIndex = 0;
    }
    const gallery = profile.gallery?.length ? profile.gallery : [profile.photo];
    extra.galleryIndex = Math.min(extra.galleryIndex, gallery.length - 1);
    const image = profileCard.querySelector('.profile-photo');
    if (image) image.src = safeImageUrl(gallery[extra.galleryIndex]);
    const controls = el('div', 'experience-gallery-controls');
    controls.innerHTML = (gallery.length > 1
      ? '<button type="button" data-experience="previous" aria-label="Photo précédente">‹</button><span>' +
        (extra.galleryIndex + 1) + ' / ' + gallery.length +
        '</span><button type="button" data-experience="next" aria-label="Photo suivante">›</button>'
      : '') +
      '<button type="button" data-experience="favorite" aria-label="Ajouter ou retirer des favoris">' +
      (extra.favorites.has(profile.id) ? '♥ Favori' : '♡ Favori') + '</button>';
    profileCard.append(controls);
    const details = el('div', 'experience-profile-details');
    const answers = Object.entries(profile.answers || {}).filter(([, value]) => typeof value === 'string' && value.trim());
    details.innerHTML = (profile.sharedInterests?.length
      ? '<p><strong>En commun</strong> · ' + esc(profile.sharedInterests.join(', ')) + '</p>' : '') +
      answers.map(([question, answer]) => '<p><strong>' + esc(question) + '</strong><br>' + esc(answer) + '</p>').join('') +
      (profile.hasVoiceIntro ? '<button type="button" data-voice-profile="' + esc(profile.id) +
        '">Écouter la présentation vocale</button>' : '');
    if (details.innerHTML) profileCard.querySelector('.profile-content')?.append(details);
  };
  profileCard?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-voice-profile]');
    if (!button) return;
    button.disabled = true;
    try {
      const [row] = await supabaseJson('/rest/v1/profiles?id=eq.' + button.dataset.voiceProfile + '&select=voice_intro_data');
      const source = row?.voice_intro_data || '';
      if (!/^data:audio\/(webm|ogg|mpeg|mp4|wav|x-wav)(;[^,]*)?,/i.test(source)) throw new Error('Audio indisponible.');
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.src = source;
      button.replaceWith(audio);
      audio.play().catch(() => {});
    } catch { showToast('Présentation vocale indisponible.'); button.disabled = false; }
  });
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-experience]');
    if (!button) return;
    const action = button.dataset.experience;
    if (!['favorites', 'daily', 'favorite', 'previous', 'next'].includes(action)) return;
    event.stopPropagation();
    const profile = currentProfile();
    if (action === 'favorites') {
      extra.favoritesOnly = !extra.favoritesOnly;
      suggestion.hidden = true;
      state.index = 0;
    } else if (action === 'daily') {
      extra.favoritesOnly = false;
      const list = filteredProfiles();
      const shortlist = list.slice(0, 5);
      if (!shortlist.length) {
        state.index = 0;
        suggestion.hidden = true;
        showToast('Aucun profil disponible pour le moment.');
      } else {
        const day = Math.floor(Date.now() / 86400000);
        state.index = list.findIndex((item) => item.id === shortlist[day % shortlist.length].id);
        const selected = list[state.index];
        const shared = selected.sharedInterests || [];
        suggestion.textContent = 'Suggestion du jour · ' + selected.name + ' · ' +
          (shared.length ? 'Intérêts communs : ' + shared.join(', ') : 'Compatibilité indicative : ' + selected.score + '%');
        suggestion.hidden = false;
      }
    } else if (!profile) return;
    else if (action === 'favorite') {
      loadFavorites();
      if (extra.favorites.has(profile.id)) extra.favorites.delete(profile.id);
      else extra.favorites.add(profile.id);
      localStorage.setItem(userKey(), JSON.stringify([...extra.favorites]));
    } else {
      const count = profile.gallery?.length || 1;
      extra.galleryIndex = (extra.galleryIndex + (action === 'next' ? 1 : count - 1)) % count;
    }
    renderProfile();
  });

  // Profile options are saved independently from the main profile form.
  const options = el('section', 'experience-card');
  options.innerHTML = '<h3>Galerie et présentation</h3><p>Ajoute jusqu’à cinq photos en plus de ta photo principale.</p>' +
    '<div class="experience-photo-grid" id="experienceGallery"></div>' +
    '<label>Ajouter des photos <input id="experiencePhotos" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>' +
    '<label>Présentation vocale <input id="experienceVoice" type="file" accept="audio/webm,audio/ogg,audio/mpeg,audio/mp4,audio/wav"></label>' +
    '<button class="ghost-button" type="button" id="experienceRecordVoice">Enregistrer un vocal</button>' +
    '<div id="experienceVoicePreview"></div><div id="experienceQuestions"></div>' +
    '<button class="primary-button" type="button" data-experience="save-options">Enregistrer ces options</button>' +
    '<p class="muted-copy" id="experienceOptionsStatus" role="status"></p>';
  profileForm?.after(options);
  $('#experienceQuestions').innerHTML = questions.map((question, index) =>
    '<label>' + esc(question) + '<input type="text" maxlength="180" data-answer="' + index + '" placeholder="Ta réponse"></label>').join('');
  let galleryDraft = [];
  let voiceDraft = '';
  let optionsOwner = '';
  let optionsVersion = '';
  let optionsDirty = false;
  function showGalleryDraft() {
    $('#experienceGallery').innerHTML = galleryDraft.map((url, index) =>
      '<div><img src="' + esc(safeImageUrl(url)) + '" alt="Photo supplémentaire">' +
      '<button type="button" data-remove-photo="' + index + '">Retirer</button></div>').join('');
    $('#experienceVoicePreview').innerHTML = voiceDraft
      ? '<audio controls src="' + esc(voiceDraft) + '"></audio><button type="button" data-remove-voice>Retirer le vocal</button>' : '';
  }
  const originalRenderForm = renderProfileForm;
  renderProfileForm = function() {
    originalRenderForm();
    const record = state.currentProfileRecord || {};
    const owner = record.id || '';
    const version = JSON.stringify([record.photo_urls, record.personality_answers, record.voice_intro_data]);
    if (optionsOwner === owner && (optionsDirty || optionsVersion === version)) return;
    optionsOwner = owner;
    optionsVersion = version;
    optionsDirty = false;
    galleryDraft = [...(record.photo_urls || [])].slice(0, 5);
    voiceDraft = /^data:audio\/(webm|ogg|mpeg|mp4|wav|x-wav)(;[^,]*)?,/i.test(record.voice_intro_data || '') ? record.voice_intro_data : '';
    options.querySelectorAll('[data-answer]').forEach((field) => {
      field.value = record.personality_answers?.[questions[Number(field.dataset.answer)]] || '';
    });
    $('#experiencePhotos').value = '';
    $('#experienceVoice').value = '';
    showGalleryDraft();
  };
  options.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove-photo]');
    if (remove) { optionsDirty = true; galleryDraft.splice(Number(remove.dataset.removePhoto), 1); showGalleryDraft(); }
    if (event.target.closest('[data-remove-voice]')) { optionsDirty = true; voiceDraft = ''; showGalleryDraft(); }
  });
  options.addEventListener('input', () => { optionsDirty = true; });
  options.addEventListener('change', () => { optionsDirty = true; });
  async function setVoiceFile(file) {
    if (!file) return;
    if (!/^audio\/(webm|ogg|mpeg|mp4|wav|x-wav)(;.*)?$/i.test(file.type) || file.size > 350000) {
      $('#experienceVoice').value = '';
      showToast('Choisis un fichier audio de 350 Ko maximum.');
      return;
    }
    voiceDraft = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    }).catch(() => '');
    optionsDirty = true;
    showGalleryDraft();
  }
  $('#experienceVoice').addEventListener('change', (event) => setVoiceFile(event.target.files?.[0]));
  let recorder = null;
  let voiceStream = null;
  let voiceTimer = null;
  const recordButton = $('#experienceRecordVoice');
  recordButton.addEventListener('click', async () => {
    if (recorder?.state === 'recording') { recorder.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      showToast('Enregistrement vocal indisponible sur cet appareil.');
      return;
    }
    recordButton.disabled = true;
    try {
      voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];
      const type = ['audio/webm', 'audio/ogg', 'audio/mp4'].find((item) => MediaRecorder.isTypeSupported(item));
      recorder = new MediaRecorder(voiceStream, type ? { mimeType: type, audioBitsPerSecond: 64000 } : undefined);
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = async () => {
        window.clearTimeout(voiceTimer);
        voiceStream?.getTracks().forEach((track) => track.stop());
        recordButton.textContent = 'Enregistrer un vocal';
        await setVoiceFile(new Blob(chunks, { type: recorder.mimeType || type || 'audio/webm' }));
        recorder = null;
      };
      recorder.start();
      recordButton.textContent = 'Terminer l’enregistrement';
      voiceTimer = window.setTimeout(() => { if (recorder?.state === 'recording') recorder.stop(); }, 15000);
    } catch {
      voiceStream?.getTracks().forEach((track) => track.stop());
      showToast('Le microphone est indisponible.');
    } finally { recordButton.disabled = false; }
  });
  window.addEventListener('pagehide', () => {
    if (recorder?.state === 'recording') recorder.stop();
    voiceStream?.getTracks().forEach((track) => track.stop());
  });
  async function uploadGalleryPhoto(file, user) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      throw new Error('Photo non valide, limite de 5 Mo.');
    }
    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
    const path = user.id + '/gallery-' + crypto.randomUUID() + '.' + extension;
    const base = supabaseConfig.url.replace(/\/$/, '');
    const response = await fetch(base + '/storage/v1/object/avatars/' + path, {
      method: 'POST',
      headers: { apikey: supabaseConfig.anonKey, Authorization: 'Bearer ' + currentToken(), 'Content-Type': file.type },
      body: file,
    });
    if (!response.ok) throw new Error('Impossible d’ajouter la photo.');
    return base + '/storage/v1/object/public/avatars/' + path;
  }
  options.querySelector('[data-experience="save-options"]').addEventListener('click', async (event) => {
    const saveButton = event.currentTarget;
    const user = currentUser();
    const status = $('#experienceOptionsStatus');
    if (!user || !state.currentProfileRecord?.id) { status.textContent = 'Enregistre d’abord ton profil.'; return; }
    const files = [...($('#experiencePhotos').files || [])];
    if (galleryDraft.length + files.length > 5) { status.textContent = 'Cinq photos supplémentaires au maximum.'; return; }
    saveButton.disabled = true;
    try {
      const uploaded = [];
      for (const file of files) uploaded.push(await uploadGalleryPhoto(file, user));
      const answers = {};
      options.querySelectorAll('[data-answer]').forEach((field) => {
        if (field.value.trim()) answers[questions[Number(field.dataset.answer)]] = field.value.trim();
      });
      const photos = [...galleryDraft, ...uploaded];
      const [saved] = await supabaseJson('/rest/v1/profiles?user_id=eq.' + user.id, {
        method: 'PATCH', prefer: 'return=representation',
        body: { photo_urls: photos, personality_answers: answers, voice_intro_data: voiceDraft || null },
      });
      if (!saved) throw new Error('Profil non enregistré.');
      state.currentProfileRecord = saved;
      localStorage.setItem('mbifeLocalProfileDraft', JSON.stringify(saved));
      galleryDraft = photos;
      optionsDirty = false;
      $('#experiencePhotos').value = '';
      $('#experienceVoice').value = '';
      showGalleryDraft();
      status.textContent = 'Options enregistrées.';
      await loadRemoteProfiles();
      renderProfile();
    } catch (error) {
      status.textContent = 'Enregistrement impossible. Vérifie que la migration des fonctionnalités est appliquée.';
    } finally { saveButton.disabled = false; }
  });
  renderProfileForm();
  renderProfile();

  // Replies and reactions use the existing conversation and match records.
  const replyPattern = /^\[\[mbife-reply:([0-9a-f-]{36})\]\]\n([\s\S]*)$/i;
  function splitReply(body) {
    const match = String(body || '').match(replyPattern);
    return match ? { id: match[1], body: match[2] } : { id: '', body: String(body || '') };
  }
  function findMessage(id) {
    return Object.values(state.remoteMessages).flat().find((message) => message.id === id);
  }
  const originalPreview = messagePreview;
  messagePreview = function(body) { return originalPreview(splitReply(body).body); };
  const originalContent = renderMessageContent;
  renderMessageContent = function(body) {
    const reply = splitReply(body);
    const parent = reply.id ? findMessage(reply.id) : null;
    const quote = reply.id ? '<div class="experience-quote">' +
      esc(parent ? messagePreview(parent.body) : 'Message indisponible') + '</div>' : '';
    const place = reply.body.match(/^(Lieu de rendez-vous : .+?) · (https:\/\/www\.openstreetmap\.org\/search\?query=[^\s]+)$/);
    if (place) return quote + esc(place[1]) + '<br><a href="' + esc(place[2]) +
      '" target="_blank" rel="noopener noreferrer">Voir sur la carte</a>';
    return quote + originalContent(reply.body);
  };
  const originalSend = sendRemoteMessage;
  sendRemoteMessage = async function(matchId, body) {
    const reply = extra.reply;
    const result = await originalSend(matchId, reply?.matchId === matchId
      ? '[[mbife-reply:' + reply.id + ']]\n' + body : body);
    if (reply?.matchId === matchId) clearReply();
    return result;
  };
  const replyBar = el('div', 'experience-reply-bar');
  replyBar.hidden = true;
  composer?.before(replyBar);
  function clearReply() {
    extra.reply = null;
    replyBar.hidden = true;
    replyBar.innerHTML = '';
  }
  replyBar.addEventListener('click', (event) => {
    if (event.target.closest('[data-cancel-reply]')) clearReply();
  });
  function activeMatch() {
    if (!state.activeConversation?.startsWith('remote:')) return null;
    return state.remoteMatches.find((match) => match.id === state.activeConversation.slice(7)) || null;
  }
  function sideFor(match) { return match.user_a_id === currentUser()?.id ? 'a' : 'b'; }
  async function updateMatch(match, fields) {
    const [updated] = await supabaseJson('/rest/v1/matches?id=eq.' + match.id, {
      method: 'PATCH', prefer: 'return=representation', body: fields,
    });
    if (!updated) throw new Error('Conversation non mise à jour.');
    Object.assign(match, updated);
  }
  function readConversation(match, messages) {
    if (state.activePanel !== 'messages' || !messages.length) return;
    const side = sideFor(match);
    const incoming = messages.filter((message) => message.sender_id !== currentUser()?.id);
    const latest = incoming.at(-1)?.created_at;
    if (!latest || Date.parse(match['read_' + side + '_at'] || '') >= Date.parse(latest)) return;
    const key = match.id + ':' + latest;
    if (extra.lastReadAttempt.get(key) > Date.now() - 30000) return;
    extra.lastReadAttempt.set(key, Date.now());
    updateMatch(match, { ['read_' + side + '_at']: latest }).catch(() => {});
  }
  const originalChat = renderChat;
  renderChat = function() {
    originalChat();
    const match = activeMatch();
    if (!match) { clearReply(); return; }
    if (extra.reply && extra.reply.matchId !== match.id) clearReply();
    const messages = state.remoteMessages[match.id] || [];
    const side = sideFor(match);
    const other = side === 'a' ? 'b' : 'a';
    const otherRead = Date.parse(match['read_' + other + '_at'] || '');
    const typingAt = Date.parse(match['typing_' + other + '_at'] || '');
    let typing = $('#experienceTyping');
    if (!typing) {
      typing = el('p', 'experience-typing');
      typing.id = 'experienceTyping';
      typing.setAttribute('role', 'status');
      composer?.before(typing);
    }
    typing.textContent = Date.now() - typingAt < 10000 ? 'Cette personne écrit…' : '';
    typing.hidden = !typing.textContent;
    const rows = [...chatThread.querySelectorAll('.message-row')];
    rows.forEach((row, index) => {
      const message = messages[index];
      if (!message) return;
      const mine = message.sender_id === currentUser()?.id;
      const reactions = [match.reactions_a?.[message.id], match.reactions_b?.[message.id]].filter(Boolean);
      const actions = el('details', 'experience-message-actions');
      actions.innerHTML = '<summary>Actions</summary><div>' +
        '<button type="button" data-message-action="reply" data-id="' + esc(message.id) + '">Répondre</button>' +
        ['❤️', '😂', '👍'].map((emoji) => '<button type="button" data-message-action="react" data-id="' +
          esc(message.id) + '" data-emoji="' + esc(emoji) + '">' + emoji + '</button>').join('') +
        (mine ? '<button type="button" data-message-action="delete" data-id="' + esc(message.id) + '">Supprimer</button>' : '') +
        '</div>';
      row.querySelector('.bubble-wrap')?.append(actions);
      if (reactions.length) row.querySelector('.bubble-wrap')?.append(el('span', 'experience-reactions', reactions.map(esc).join(' ')));
      if (mine && otherRead >= Date.parse(message.created_at)) {
        row.querySelector('.bubble-wrap')?.append(el('span', 'experience-read', 'Lu'));
      }
    });
    readConversation(match, messages);
  };
  chatThread.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-message-action]');
    const match = activeMatch();
    if (!button || !match) return;
    const message = findMessage(button.dataset.id);
    if (!message || message.match_id !== match.id) return;
    button.closest('details').open = false;
    if (button.dataset.messageAction === 'reply') {
      extra.reply = { id: message.id, matchId: match.id };
      replyBar.innerHTML = '<span>Réponse à · ' + esc(messagePreview(message.body).slice(0, 100)) +
        '</span><button type="button" data-cancel-reply>Annuler</button>';
      replyBar.hidden = false;
      messageInput.focus();
      return;
    }
    button.disabled = true;
    try {
      if (button.dataset.messageAction === 'react') {
        const field = 'reactions_' + sideFor(match);
        const reactions = { ...(match[field] || {}) };
        if (reactions[message.id] === button.dataset.emoji) delete reactions[message.id];
        else reactions[message.id] = button.dataset.emoji;
        await updateMatch(match, { [field]: reactions });
      } else if (button.dataset.messageAction === 'delete') {
        if (message.sender_id !== currentUser()?.id || !window.confirm('Supprimer ce message pour la conversation ?')) return;
        const removed = await supabaseJson('/rest/v1/messages?id=eq.' + message.id +
          '&sender_id=eq.' + currentUser().id, { method: 'DELETE', prefer: 'return=representation' });
        if (!removed?.length) throw new Error('Message non supprimé.');
        await loadRemoteMessages();
      }
      renderChat();
    } catch { showToast('Action impossible pour le moment.'); }
    finally { button.disabled = false; }
  });
  let typingTimer;
  async function publishTyping(active) {
    const match = activeMatch();
    if (!match || state.activePanel !== 'messages') return;
    if (active && Date.now() - extra.lastTyping < 4000) return;
    if (active) extra.lastTyping = Date.now();
    const field = 'typing_' + sideFor(match) + '_at';
    try { await updateMatch(match, { [field]: active ? new Date().toISOString() : null }); } catch {}
  }
  messageInput?.addEventListener('input', () => {
    window.clearTimeout(typingTimer);
    publishTyping(Boolean(messageInput.value.trim()));
    typingTimer = window.setTimeout(() => publishTyping(false), 5000);
  });
  messageInput?.addEventListener('blur', () => { window.clearTimeout(typingTimer); publishTyping(false); });
  const composerTools = composer?.querySelector('.composer-tools');
  const ideasButton = el('button', 'composer-tool');
  ideasButton.type = 'button';
  setMessageControl(ideasButton, 'idea', 'Idée');
  const placeButton = el('button', 'composer-tool');
  placeButton.type = 'button';
  setMessageControl(placeButton, 'place', 'Lieu');
  composerTools?.append(ideasButton, placeButton);
  const starters = ['Quel endroit aimerais-tu découvrir cette année ?', 'Quel est ton dimanche idéal ?', 'Qu’est-ce qui te fait toujours sourire ?'];
  let starterIndex = 0;
  ideasButton.addEventListener('click', () => {
    messageInput.value = starters[starterIndex++ % starters.length];
    messageInput.focus();
  });
  const placeDialog = el('dialog', 'experience-dialog');
  placeDialog.innerHTML = '<form><h3>Partager un lieu</h3><label>Nom ou adresse du lieu' +
    '<input required maxlength="160" placeholder="Ex. Café central, Dakar"></label>' +
    '<div><button type="button" data-close>Annuler</button><button type="submit">Préparer le message</button></div></form>';
  document.body.append(placeDialog);
  placeButton.addEventListener('click', () => placeDialog.showModal());
  placeDialog.querySelector('[data-close]').addEventListener('click', () => placeDialog.close());
  placeDialog.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = placeDialog.querySelector('input');
    const place = input.value.trim();
    if (!place) return;
    messageInput.value = 'Lieu de rendez-vous : ' + place + ' · https://www.openstreetmap.org/search?query=' + encodeURIComponent(place);
    input.value = '';
    placeDialog.close();
    messageInput.focus();
  });

  const originalTrackMatches = trackNewMatches;
  trackNewMatches = function() {
    const fresh = state.matchesReady && state.remoteMatches.some((match) => !state.seenMatchIds.includes(match.id));
    originalTrackMatches();
    if (fresh) {
      const celebration = el('div', 'experience-match-celebration', '♥ Nouveau match !');
      celebration.setAttribute('role', 'status');
      document.body.append(celebration);
      window.setTimeout(() => celebration.remove(), 2800);
    }
  };

  // Community events.
  const events = el('section', 'experience-card experience-events');
  events.innerHTML = '<h2>Événements mbifê</h2><p>Découvre les rencontres près de ta ville.</p>' +
    '<details><summary>Proposer un événement</summary><form id="experienceEventForm">' +
    '<label>Titre <input name="title" required maxlength="70"></label>' +
    '<label>Date et heure <input name="date" type="datetime-local" required></label>' +
    '<label>Ville <input name="city" required maxlength="70"></label>' +
    '<label>Lieu <input name="place" required maxlength="100"></label>' +
    '<label>Description <textarea name="description" required maxlength="180" rows="3"></textarea></label>' +
    '<button class="primary-button" type="submit">Publier l’événement</button></form></details>' +
    '<div class="experience-event-filter"><label><input type="checkbox" id="experienceAllCities"> Toutes les villes</label>' +
    '<button type="button" class="ghost-button" id="experienceRefreshEvents">Actualiser</button></div>' +
    '<div id="experienceEventList" role="status"></div>';
  $('#viralPanel')?.append(events);
  let eventRows = [];
  function renderEvents() {
    const city = String(state.currentProfileRecord?.city || '').trim().toLocaleLowerCase('fr');
    const all = $('#experienceAllCities').checked || !city;
    const rows = eventRows.filter((row) => {
      const data = row.event_details;
      return data && Date.parse(data.date) >= Date.now() && (all || String(data.city).trim().toLocaleLowerCase('fr') === city);
    }).sort((a, b) => Date.parse(a.event_details.date) - Date.parse(b.event_details.date));
    const list = $('#experienceEventList');
    list.innerHTML = rows.length ? rows.map((row) => {
      const item = row.event_details;
      return '<article class="experience-event"><h3>' + esc(item.title) + '</h3><p>' +
        esc(new Date(item.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })) +
        ' · ' + esc(item.city) + ' · ' + esc(item.place) + '</p><p>' + esc(item.description) + '</p>' +
        '<button class="ghost-button" type="button" data-calendar="' + esc(row.id) + '">Ajouter au calendrier</button></article>';
    }).join('') : '<p>Aucun événement à venir dans cette sélection.</p>';
  }
  async function loadEvents() {
    try {
      eventRows = await supabaseJson('/rest/v1/annonces?event_details=not.is.null&select=id,event_details&order=created_at.desc&limit=100');
      if (!Array.isArray(eventRows)) eventRows = [];
      renderEvents();
    } catch { $('#experienceEventList').textContent = 'Événements indisponibles. La migration des fonctionnalités doit être appliquée.'; }
  }
  $('#experienceAllCities').addEventListener('change', renderEvents);
  $('#experienceRefreshEvents').addEventListener('click', loadEvents);
  $('#experienceEventForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const user = currentUser();
    if (!user) { showToast('Connecte-toi pour publier.'); return; }
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    const date = new Date(fields.date);
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) { showToast('Choisis une date à venir.'); return; }
    const data = { title: fields.title.trim(), date: date.toISOString(), city: fields.city.trim(),
      place: fields.place.trim(), description: fields.description.trim() };
    if (!data.title || !data.city || !data.place || !data.description) return;
    try {
      await supabaseJson('/rest/v1/annonces', { method: 'POST', prefer: 'return=representation', body: {
        body: 'Événement · ' + data.title + ' · ' + data.city,
        anonymous: false, author_id: user.id, author_name: state.currentProfileRecord?.display_name || 'Membre',
        event_details: data,
      } });
      form.reset();
      form.closest('details').open = false;
      await loadEvents();
      showToast('Événement publié.');
    } catch { showToast('Publication impossible. Vérifie que la migration est appliquée.'); }
  });
  $('#experienceEventList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-calendar]');
    const data = eventRows.find((row) => row.id === button?.dataset.calendar)?.event_details;
    if (!data) return;
    const escapeIcs = (value) => String(value).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
    const stamp = (date) => new Date(date).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const content = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//mbifê//Events//FR', 'BEGIN:VEVENT',
      'UID:' + button.dataset.calendar + '@mbife', 'DTSTAMP:' + stamp(Date.now()), 'DTSTART:' + stamp(data.date),
      'SUMMARY:' + escapeIcs(data.title), 'LOCATION:' + escapeIcs(data.place + ', ' + data.city),
      'DESCRIPTION:' + escapeIcs(data.description), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mbife-evenement.ics';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const originalSetPanel = setPanel;
  setPanel = function(panel) {
    originalSetPanel(panel);
    if (panel === 'viral') loadEvents();
    if (panel !== 'messages') {
      const typing = $('#experienceTyping');
      if (typing) typing.hidden = true;
      clearReply();
    }
  };
  if (state.activePanel === 'viral') loadEvents();

  // Language, installation and the existing pause setting.
  const settings = $('#settingsPanel .settings-grid');
  const preferences = el('article', 'settings-card experience-card');
  preferences.innerHTML = '<h2>Langue et installation</h2>' +
    '<label>Langue <select id="experienceLanguage"><option value="fr">Français</option><option value="en">English</option></select></label>' +
    '<button class="ghost-button" type="button" id="experienceInstall">Installer mbifê</button>' +
    '<p id="experienceInstallHelp" role="status"></p>';
  settings?.append(preferences);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    extra.installPrompt = event;
  });
  window.addEventListener('appinstalled', () => {
    extra.installPrompt = null;
    $('#experienceInstallHelp').textContent = 'mbifê est installé.';
  });
  $('#experienceInstall').addEventListener('click', async () => {
    if (extra.installPrompt) {
      await extra.installPrompt.prompt();
      extra.installPrompt = null;
    } else {
      $('#experienceInstallHelp').textContent = 'Sur iPhone, ouvre le menu Partager puis Sur l’écran d’accueil. Sur Android, utilise le menu du navigateur puis Installer l’application.';
    }
  });
  const discreet = el('button', 'ghost-button', 'Mode discret');
  discreet.type = 'button';
  discreet.setAttribute('aria-pressed', String(!state.profileVisible));
  preferences.append(discreet);
  discreet.addEventListener('click', () => {
    const toggle = $('#profileVisibleToggle');
    if (toggle) toggle.click();
  });
  const originalSettings = renderSettings;
  renderSettings = function() {
    originalSettings();
    discreet.setAttribute('aria-pressed', String(!state.profileVisible));
    discreet.textContent = state.profileVisible ? 'Activer le mode discret' : 'Quitter le mode discret';
  };

  // Translate interface labels without changing messages or profile text.
  const translations = new Map([
    ['Découvrir','Discover'], ['Mon profil','My profile'], ['Profil','Profile'], ['Matches','Matches'],
    ['Messages','Messages'], ['Annonces','Posts'], ['Paramètres','Settings'], ['À propos','About'],
    ['Aujourd\'hui','Today'], ['Découvre des profils vraiment alignés.','Discover profiles that suit you.'],
    ['Profils réels','Real profiles'], ['Matches privés','Private matches'], ['Messages sécurisés','Messages'],
    ['Bêta privée','Private beta'], ['Mode respect','Respect mode'], ['Tous','All'], ['Sérieux','Serious'],
    ['Créatif','Creative'], ['Près de moi','Near me'], ['Vérifié','Verified'], ['Favoris','Favorites'],
    ['♡ Favori','♡ Favorite'], ['♥ Favori','♥ Favorited'], ['♡ Favoris','♡ Favorites'],
    ['Tous les profils','All profiles'], ['Suggestion du jour','Daily suggestion'],
    ['En commun','In common'], ['Présentation vocale','Voice introduction'],
    ['Écouter la présentation vocale','Listen to voice introduction'],
    ['Aucun profil pour le moment','No profiles right now'], ['Modifier les filtres','Edit filters'],
    ['Essaie d’élargir tes filtres ou reviens plus tard pour découvrir de nouveaux profils.','Try broadening your filters or come back later.'],
    ['Retour','Back'], ['Passer','Pass'], ['Aimer','Like'], ['Signaler','Report'], ['Bloquer','Block'],
    ['Intention','Intent'], ['Centres d’intérêt','Interests'], ['Centres d\'intérêt','Interests'],
    ['Nom public','Public name'], ['Âge','Age'], ['Age','Age'], ['Ville','City'], ['Bio','Bio'],
    ['Je suis','I am'], ['Je veux voir','I want to see'], ['Choisir','Choose'], ['Femme','Woman'],
    ['Homme','Man'], ['Autre','Other'], ['Automatique','Automatic'], ['Des femmes','Women'],
    ['Des hommes','Men'], ['Tout le monde','Everyone'], ['Photo de profil','Profile photo'],
    ['Profil public','Public profile'], ['Profil complété','Profile completion'], ['Enregistrer','Save'],
    ['Rafraîchir','Refresh'], ['Localisation approximative','Approximate location'],
    ['Utiliser ma position','Use my location'], ['Profil synchronisé','Profile synced'],
    ['Nom public à compléter','Public name needed'], ['Profil à compléter','Complete your profile'],
    ['Connexion','Log in'], ['Inscription','Sign up'], ['Email','Email'], ['Mot de passe','Password'],
    ['Continuer avec Google','Continue with Google'], ['Créer mon compte avec Google','Create my account with Google'],
    ['Mot de passe oublié','Forgot password'], ['Se déconnecter','Log out'],
    ['Matches récents','Recent matches'], ['Nouveaux matches','New matches'], ['Conversations','Conversations'],
    ['Pas encore de match','No matches yet'], ['Aucune conversation','No conversations'],
    ['Découvrir les profils','Discover profiles'], ['Notifications','Notifications'],
    ['Photo','Photo'], ['Vocal','Voice'], ['Idée','Idea'], ['Lieu','Place'], ['Envoyer','Send'],
    ['Actions','Actions'], ['Répondre','Reply'], ['Supprimer','Delete'], ['Annuler','Cancel'],
    ['Lu','Read'], ['Cette personne écrit…','Typing…'], ['Nouvelle conversation','New conversation'],
    ['Galerie et présentation','Gallery and introduction'], ['Ajouter des photos','Add photos'],
    ['Retirer','Remove'], ['Retirer le vocal','Remove audio'], ['Enregistrer ces options','Save these options'],
    ['Enregistrer un vocal','Record audio'], ['Terminer l’enregistrement','Stop recording'],
    ['Options enregistrées.','Options saved.'], ['Ta réponse','Your answer'],
    ['Quel serait ton dimanche idéal ?','What would your ideal Sunday be like?'],
    ['Quelle activité te fait perdre la notion du temps ?','What activity makes you lose track of time?'],
    ['Quelle qualité apprécies-tu chez quelqu’un ?','What quality do you appreciate in someone?'],
    ['Paramètres mbifê','mbifê settings'], ['Thème sombre','Dark theme'], ['Apparence','Appearance'],
    ['Visibilité','Visibility'], ['Profil visible','Profile visible'], ['Alertes','Alerts'],
    ['Langue et installation','Language and installation'], ['Langue','Language'],
    ['Installer mbifê','Install mbifê'], ['Mode discret','Discreet mode'],
    ['Activer le mode discret','Enable discreet mode'], ['Quitter le mode discret','Leave discreet mode'],
    ['Événements mbifê','mbifê events'], ['Proposer un événement','Suggest an event'],
    ['Titre','Title'], ['Date et heure','Date and time'], ['Description','Description'],
    ['Publier l’événement','Publish event'], ['Toutes les villes','All cities'], ['Actualiser','Refresh'],
    ['Ajouter au calendrier','Add to calendar'], ['Aucun événement à venir dans cette sélection.','No upcoming events in this selection.'],
    ['Fil des annonces','Post feed'], ['Dernières publications','Recent posts'], ['Publier l\'annonce','Publish post'],
    ['Partager un lieu','Share a place'], ['Nom ou adresse du lieu','Place name or address'],
    ['Préparer le message','Prepare message'], ['Voir sur la carte','View on map'],
    ['Signaler ce compte','Report this account'], ['Modération mbifê','mbifê moderation'],
    ['Signalements','Reports'], ['Profils','Profiles'], ['Tester une notification','Test a notification'],
    ['Mettre mon profil en pause','Pause my profile'], ['Réactiver mon profil','Reactivate my profile'],
    ['Profils bloqués','Blocked profiles'], ['À propos de mbifê','About mbifê'],
    ['Suggestion du jour ·','Daily suggestion ·'], ['Profil complété','Profile completion'],
  ]);
  const nodeTranslations = new WeakMap();
  const attributeTranslations = new WeakMap();
  const excluded = '.bubble,.profile-bio,.profile-title,.interest-row,.intent-card,.annonces-feed,.experience-event,.conversation,.mini-card,.new-match,.experience-profile-details,.experience-quote';
  function translated(value) { return translations.get(value) || value; }
  function translateText(node) {
    if (!node.parentElement || node.parentElement.closest('script,style,textarea,option[value="fr"],option[value="en"],' + excluded)) return;
    let record = nodeTranslations.get(node);
    if (!record || node.data !== record.shown) record = { original: node.data, shown: node.data };
    const original = record.original;
    const trimmed = original.trim();
    if (!trimmed) return;
    const next = extra.language === 'en' ? original.replace(trimmed, translated(trimmed)) : original;
    record.shown = next;
    nodeTranslations.set(node, record);
    if (node.data !== next) node.data = next;
  }
  function translateElement(node) {
    if (node.closest?.(excluded)) return;
    let saved = attributeTranslations.get(node) || {};
    ['placeholder', 'title', 'aria-label'].forEach((name) => {
      const value = node.getAttribute(name);
      if (value === null) return;
      if (!saved[name] || value !== saved[name].shown) saved[name] = { original: value, shown: value };
      const next = extra.language === 'en' ? translated(saved[name].original) : saved[name].original;
      saved[name].shown = next;
      if (value !== next) node.setAttribute(name, next);
    });
    attributeTranslations.set(node, saved);
  }
  function translateTree(root) {
    if (root.nodeType === Node.TEXT_NODE) { translateText(root); return; }
    if (!(root instanceof Element) || root.matches('script,style')) return;
    translateElement(root);
    root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(translateElement);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) translateText(node);
  }
  const language = $('#experienceLanguage');
  language.value = extra.language;
  document.documentElement.lang = extra.language;
  language.addEventListener('change', () => {
    extra.language = language.value === 'en' ? 'en' : 'fr';
    localStorage.setItem('mbifeLanguage', extra.language);
    document.documentElement.lang = extra.language;
    translateTree(document.body);
  });
  if (extra.language === 'en') translateTree(document.body);
  new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.type === 'characterData') translateText(mutation.target);
      else mutation.addedNodes.forEach(translateTree);
    });
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
})();
