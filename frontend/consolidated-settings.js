(() => {
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const button = (id, label) => `<button type="button" id="${id}">${label}</button>`;
  const choices = (items, selected) => items.map(([value, label]) => `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('');
  function statusBadge(ready, label) { return `<span class="voice-provider-health" data-state="${ready ? 'valid' : 'off'}"><i></i><span>${escapeHtml(label)}</span></span>`; }

  async function renderAiBrain(host, { request, workspace }) {
    const status = await request('status');
    const smart = status.smart || {};
    const gemini = smart.gemini || {};
    const hermes = smart.hermes || {};
    const taskEngine = smart.taskEngine || status.settings?.taskEngine || 'stonic';
    host.innerHTML = `<div class="settings-page-heading"><span class="settings-eyebrow">AI BRAIN</span><h3>AI Brain</h3><p class="feature-muted">Gemini is Stonic’s main brain for chat, tasks, Hermes, Agent Town, research, and visuals. Manage its key and model here.</p></div>
      <section class="voice-provider-card"><header class="voice-provider-heading"><div><h4>Google Gemini</h4><p>Main conversation and task model</p></div>${statusBadge(gemini.configured, gemini.configured ? 'Key saved' : 'Not connected')}</header>
        <div class="voice-provider-fields"><label>Gemini API key<input id="brain-gemini-key" data-field="geminiKey" type="password" autocomplete="new-password" placeholder="${gemini.configured ? 'Key saved securely · leave blank to keep it' : 'Paste your Gemini API key'}"></label>
        <label>Gemini model<input id="brain-gemini-model" data-field="geminiModel" list="brain-gemini-model-options" value="${escapeHtml(smart.chatModel || 'gemini-3.8-flash')}"><datalist id="brain-gemini-model-options"></datalist></label>
        <label class="voice-engine-toggle"><input id="brain-web-research" data-field="webResearchEnabled" type="checkbox"${smart.webResearchEnabled === false ? '' : ' checked'}> Enable reviewed web research for tasks</label>
        <div class="voice-engine-actions">${button('brain-load-models', 'Load available models')}${button('brain-save', 'Save AI Brain')}</div><p id="brain-message" class="feature-muted" role="status"></p></div></section>
      <section class="voice-provider-card"><header class="voice-provider-heading"><div><h4>Task engine</h4><p>Controls multi-step tool tasks. Gemini remains the model when Stonic or Hermes runs them.</p></div>${statusBadge(taskEngine === 'stonic' || hermes.available, taskEngine === 'hermes' ? (hermes.available ? 'Hermes available' : 'Hermes unavailable') : 'Stonic agent')}</header>
        <div class="voice-provider-fields"><label>Task engine<select id="brain-task-engine" data-field="taskEngine">${choices([['stonic', 'Stonic agent'], ['hermes', 'Hermes Agent']], taskEngine)}</select></label><p class="feature-muted">Tool actions still use Stonic’s review flow. Hermes can be selected only when its local runtime is installed.</p>${button('brain-task-save', 'Save task engine')}</div></section>`;
    const message = host.querySelector('#brain-message');
    host.querySelector('#brain-load-models').onclick = async event => {
      const control = event.currentTarget; control.disabled = true;
      try {
        const result = await request('smart/models');
        const list = host.querySelector('#brain-gemini-model-options'); list.replaceChildren();
        for (const item of result.items || []) { const option = document.createElement('option'); option.value = item.id; option.label = item.displayName || item.id; list.append(option); }
        message.textContent = `${(result.items || []).length} Gemini models loaded.`;
      } catch (error) { message.textContent = error.message; }
      finally { control.disabled = false; }
    };
    host.querySelector('#brain-save').onclick = async event => {
      const control = event?.currentTarget || host.querySelector('#brain-save'), key = host.querySelector('#brain-gemini-key'); control.disabled = true;
      try {
        await request('smart/configure', 'POST', { enabled: true, apiKey: key.value.trim(), chatModel: host.querySelector('#brain-gemini-model').value.trim(), webResearchEnabled: host.querySelector('#brain-web-research').checked });
        key.value = ''; message.textContent = 'Gemini settings saved. The key is stored securely on this PC.';
        await workspace.refresh(); window.stonicFeatures?.markSaved();
      } catch (error) { message.textContent = error.message; }
      finally { control.disabled = false; }
    };
    host.querySelector('#brain-task-save').onclick = async event => {
      const control = event?.currentTarget || host.querySelector('#brain-task-save'), selected = host.querySelector('#brain-task-engine').value; control.disabled = true;
      try {
        if (selected === 'hermes' && !hermes.available) throw new Error('The Hermes runtime is not installed on this PC.');
        await request('settings', 'PATCH', { taskEngine: selected }); await workspace.refresh(); window.stonicFeatures?.markSaved();
        message.textContent = `Task engine set to ${selected === 'hermes' ? 'Hermes Agent' : 'Stonic agent'}.`;
      } catch (error) { message.textContent = error.message; }
      finally { control.disabled = false; }
    };
  }

  async function renderVoiceEngine(host, { request, workspace, renderOfflineSpeech }) {
    const status = await request('status');
    const eleven = status.elevenLabs || {};
    const settings = status.settings || {};
    const workspaceSettings = workspace.state().settings || {};
    const originalVoiceReady = status.originalVoice?.configured === true;
    const liveMode = settings.voiceMode === 'original' && !originalVoiceReady ? 'compatible' : (settings.voiceMode || 'compatible');
    const voices = [{ id: eleven.voiceId || 'JBFqnCBsd6RMkjVDRZzb', name: eleven.voiceId ? `Saved voice · ${eleven.voiceId}` : 'Rachel · default' }];
    host.innerHTML = `<div class="settings-page-heading"><span class="settings-eyebrow">VOICE ENGINE</span><h3>Voice engine</h3><p class="feature-muted">Configure ElevenLabs output and the live conversation path in one place. Gemini remains the brain; ElevenLabs turns its replies into speech.</p></div>
      <section class="voice-provider-card"><header class="voice-provider-heading"><div><h4>ElevenLabs speech</h4><p>Voice for spoken chat replies and compatible live conversation</p></div>${statusBadge(eleven.configured, eleven.configured ? 'Key saved · check connection' : 'Not connected')}</header>
        <div class="voice-provider-fields"><label>ElevenLabs API key<input id="voice-eleven-key" data-field="elevenLabsKey" type="password" autocomplete="new-password" placeholder="${eleven.configured ? 'Key saved securely · leave blank to keep it' : 'Paste your ElevenLabs API key'}"></label>
        <label>Speech model<select id="voice-eleven-model" data-field="elevenLabsModel">${choices([['eleven_flash_v2_5', 'Flash 2.5 · fastest'], ['eleven_turbo_v2_5', 'Turbo 2.5 · balanced'], ['eleven_multilingual_v2', 'Multilingual v2']], eleven.model || 'eleven_flash_v2_5')}</select></label>
        <label>Voice<select id="voice-eleven-id" data-field="elevenLabsVoiceId">${choices(voices.map(item => [item.id, item.name]), eleven.voiceId || 'JBFqnCBsd6RMkjVDRZzb')}</select></label>
        <div class="voice-engine-actions">${button('voice-eleven-check', 'Check connection & load voices')}${button('voice-save', 'Save voice settings')}${eleven.configured ? button('voice-eleven-remove', 'Remove key') : ''}</div><p id="voice-message" class="feature-muted" role="status"></p></div></section>
      <section class="voice-provider-card"><header class="voice-provider-heading"><div><h4>Live conversation</h4><p>Choose how Stonic listens and responds. Compatible mode uses Gemini for replies and the selected speech engine for audio.</p></div></header>
        <div class="voice-provider-fields"><label>Conversation mode<select id="voice-live-mode" data-field="voiceMode">${choices([['compatible', 'Compatible · Gemini chat + selected voice'], ['realtime', 'Realtime WebRTC'], ...(originalVoiceReady ? [['original', 'Original Stonic voice engine']] : [])], liveMode)}</select></label>
        <label>Spoken reply engine<select id="voice-speech-engine" data-field="speechEngine">${choices([['elevenlabs', 'ElevenLabs'], ['auto', 'Automatic'], ['stonic', 'Original Stonic voice'], ['hermes', 'Hermes neural voice'], ['offline', 'Offline local voice']], settings.speechEngine || 'elevenlabs')}</select></label>
        <label>Transcription model for compatible mode<input id="voice-transcription-model" data-field="speechModel" value="${escapeHtml(workspaceSettings.speechModel || '')}" placeholder="Set the Gemini audio transcription model"></label>
        <label>Realtime model<input id="voice-realtime-model" data-field="realtimeModel" value="${escapeHtml(settings.realtimeModel || 'gpt-realtime-mini')}"></label><label>Realtime voice<input id="voice-realtime-voice" data-field="realtimeVoice" value="${escapeHtml(settings.realtimeVoice || 'marin')}"></label>
        <p class="feature-muted">For Gemini + ElevenLabs, choose Compatible mode, set a transcription model, and select ElevenLabs above. Realtime uses its own provider. Original Stonic voice uses its separately configured voice service.</p>
        <div class="voice-engine-actions">${button('voice-start', 'Start live conversation')}${button('voice-end', 'End conversation')}</div></div></section>`;
    const message = host.querySelector('#voice-message');
    host.querySelector('#voice-eleven-check').onclick = async event => {
      const control = event.currentTarget; control.disabled = true;
      try {
        const result = await request('voice/elevenlabs/catalog');
        const select = host.querySelector('#voice-eleven-id'), selected = select.value;
        select.replaceChildren(...(result.voices || []).map(item => { const option = document.createElement('option'); option.value = item.id; option.textContent = `${item.name}${item.category ? ' · ' + item.category : ''}`; return option; }));
        if ([...select.options].some(item => item.value === selected)) select.value = selected;
        message(`ElevenLabs connected. Loaded ${(result.voices || []).length} voices.`);
      } catch (error) { message(error.message); }
      finally { control.disabled = false; }
    };
    const saveVoice = async () => {
      const key = host.querySelector('#voice-eleven-key').value.trim();
      const mode = host.querySelector('#voice-live-mode').value;
      const speechEngine = host.querySelector('#voice-speech-engine').value;
      const transcription = host.querySelector('#voice-transcription-model').value.trim();
      if (mode === 'compatible' && !transcription) throw new Error('Enter a Gemini audio transcription model for Compatible live voice.');
        if (['elevenlabs', 'auto'].includes(speechEngine) && !eleven.configured && !key) throw new Error('Enter your ElevenLabs API key before selecting it for spoken replies.');
      await request('voice/elevenlabs/configure', 'POST', { ...(key ? { apiKey: key } : {}), enabled: speechEngine === 'elevenlabs' || speechEngine === 'auto', voiceId: host.querySelector('#voice-eleven-id').value, model: host.querySelector('#voice-eleven-model').value });
      await request('settings', 'PATCH', { voiceMode: mode, speechEngine, realtimeModel: host.querySelector('#voice-realtime-model').value.trim(), realtimeVoice: host.querySelector('#voice-realtime-voice').value.trim() });
      await workspace.api('settings', { method: 'POST', body: { speechModel: transcription } });
      host.querySelector('#voice-eleven-key').value = ''; await workspace.refresh(); message.textContent = 'Voice and live conversation settings saved.'; window.stonicFeatures?.markSaved();
    };
    host.querySelector('#voice-save').onclick = async event => {
      const control = event?.currentTarget || host.querySelector('#voice-save'); control.disabled = true;
      try { await saveVoice(); } catch (error) { message.textContent = error.message; }
      finally { control.disabled = false; }
    };    host.querySelector('#voice-eleven-remove')?.addEventListener('click', async event => {
      const control = event.currentTarget; control.disabled = true;
      try { await request('voice/elevenlabs/configure', 'POST', { clearKey: true, enabled: false }); await request('settings', 'PATCH', { speechEngine: 'stonic' }); host.querySelector('#voice-speech-engine').value = 'stonic'; await workspace.refresh(); message('ElevenLabs key removed. Stonic voice is selected now.'); window.stonicFeatures?.markSaved(); }
      catch (error) { message(error.message); }
      finally { control.disabled = false; }
    });
    host.querySelector('#voice-start').onclick = async event => {
      const control = event.currentTarget; control.disabled = true;
      try { await saveVoice(); await window.stonicLiveVoice.start(); }
      catch (error) { message(error.message); }
      finally { control.disabled = false; }
    };
    host.querySelector('#voice-end').onclick = () => window.stonicLiveVoice.stop();
    await renderOfflineSpeech?.();
  }

  window.stonicConsolidatedSettings = { renderAiBrain, renderVoiceEngine };
})();
