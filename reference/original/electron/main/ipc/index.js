const { registerSkillsHandlers } = require('./skills-handlers');
const { registerSystemHandlers } = require('./system-handlers');
const { registerWhatsAppHandlers } = require('./whatsapp-handlers');
const { registerHermesHandlers } = require('./hermes-handlers');
const { registerAgentTownHandlers } = require('./agenttown-handlers');
const { registerStonicRemoteHandlers } = require('./stonic-remote-handlers');
const { registerComputerHandlers } = require('./computer-handlers');
const { registerAwarenessHandlers } = require('./awareness-handlers');
const { registerMemoryHandlers } = require('./memory-handlers');
const { registerFaceLockHandlers } = require('./facelock-handlers');
const { registerOnboardingHandlers } = require('./onboarding-handlers');
const { registerVoiceBetaHandlers } = require('./voice-beta-handlers');

// Shared state for cross-module access (set by main.js after window creation)
let _mainWindow = null;
let _hermesManager = null;
let _agentTownManager = null;
let _stonicBridge = null;
let _computerManager = null;
let _awarenessManager = null;
let _memoryService = null;
let _faceLockManager = null;
let _voiceBetaManager = null;

function registerDomainHandlers() {
  registerSystemHandlers();
  // Skills needs Hermes so an on/off toggle reaches the agents too — both
  // sides read the same folder now. Passed as a getter: the manager is
  // assigned by main.js after this runs.
  registerSkillsHandlers({
    getHermesManager: () => _hermesManager,
  });
  registerWhatsAppHandlers();
  registerHermesHandlers({
    getHermesManager: () => _hermesManager,
  });
  registerAgentTownHandlers({
    getAgentTownManager: () => _agentTownManager,
  });
  // Mobile Remote. Dono cheezein getter se aati hain, seedhi value se nahi:
  // ye handlers window banne se PEHLE register hote hain, aur bridge/manager
  // us waqt mojood hi nahi hote. Getter se wo baad mein aa jate hain aur koi
  // tarteeb tootne ka khatra nahi rehta.
  registerStonicRemoteHandlers({
    getBridge: () => _stonicBridge,
    getHermesManager: () => _hermesManager,
  });
  // Computer use (Agent S3 sidecar). Getter, same reason as above.
  registerComputerHandlers({
    getComputerManager: () => _computerManager,
  });
  // Awareness (Proactive Presence ki aankhein). Getter, same reason as above.
  registerAwarenessHandlers({
    getAwarenessManager: () => _awarenessManager,
  });
  // Memory Core (Stonic ki apni yaadash). Getter, same reason as above.
  registerMemoryHandlers({
    getMemoryService: () => _memoryService,
    getHermesManager: () => _hermesManager,
  });
  // Face Lock (Settings → Profile ka taala). Getter, same reason as above.
  registerFaceLockHandlers({
    getFaceLockManager: () => _faceLockManager,
  });
  // Onboarding ka system scan (is machine ke asli haqaiq, sirf screen ke liye).
  registerOnboardingHandlers();
  // Stonic Voice (Beta): doosra, alag voice assistant — user ki apni API keys par.
  // Getter, same reason as above.
  registerVoiceBetaHandlers({
    getVoiceBetaManager: () => _voiceBetaManager,
  });
}

function setMainWindow(win) { _mainWindow = win; }
function getMainWindow() { return _mainWindow; }
function getHermesManager() { return _hermesManager; }
function setHermesManager(mgr) { _hermesManager = mgr; }
function getAgentTownManager() { return _agentTownManager; }
function setAgentTownManager(mgr) { _agentTownManager = mgr; }
function getStonicBridge() { return _stonicBridge; }
function setStonicBridge(bridge) { _stonicBridge = bridge; }
function getComputerManager() { return _computerManager; }
function setComputerManager(mgr) { _computerManager = mgr; }
function getAwarenessManager() { return _awarenessManager; }
function setAwarenessManager(mgr) { _awarenessManager = mgr; }
function getMemoryService() { return _memoryService; }
function setMemoryService(svc) { _memoryService = svc; }
function getFaceLockManager() { return _faceLockManager; }
function setFaceLockManager(mgr) { _faceLockManager = mgr; }
function getVoiceBetaManager() { return _voiceBetaManager; }
function setVoiceBetaManager(mgr) { _voiceBetaManager = mgr; }

module.exports = {
  registerDomainHandlers,
  setMainWindow,
  getMainWindow,
  getHermesManager,
  setHermesManager,
  getAgentTownManager,
  setAgentTownManager,
  getStonicBridge,
  setStonicBridge,
  getComputerManager,
  setComputerManager,
  getAwarenessManager,
  setAwarenessManager,
  getMemoryService,
  setMemoryService,
  getFaceLockManager,
  setFaceLockManager,
  getVoiceBetaManager,
  setVoiceBetaManager,
};
