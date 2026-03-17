/* ========================================
   Life Emergency Network (LEN) - Script
   Firebase-Connected Emergency System
   ======================================== */

// ---- State ----
let currentScreen = 'home-screen';
let sosActive = false;
let sosHoldTimer = null;
let sosHoldProgress = 0;
let sosProgressInterval = null;
let alertCountdownInterval = null;
let alertTimeLeft = 60;
let selectedEmergencyType = null;
let isEmergencyActive = false;
let audioCtx = null;
let currentSOSDocId = null;

// ========================================
//  REAL-TIME LEAFLET MAP GLOBALS (NEW)
// ========================================
let map = null;
let markers = {};
let helperMarkers = {};
let userMarker = null;
let mapListener = null;
let helperListener = null;
let mapInitialized = false;
let userLocation = { lat: 12.9716, lng: 77.5946 }; // Bengaluru default

// ========================================
//  LEVEL & POINTS SYSTEM (Helper Functions)
//  Used by both dashboard.html and script.js
// ========================================
function getLevelFromPoints(points) {
    if (points < 100) return 1;
    if (points < 300) return 2;
    if (points < 600) return 3;
    if (points < 1000) return 4;
    if (points < 1500) return 5;
    if (points < 2200) return 6;
    if (points < 3000) return 7;
    if (points < 4000) return 8;
    if (points < 5500) return 9;
    return 10;
}

function getPointsForNextLevel(level) {
    const thresholds = [100, 300, 600, 1000, 1500, 2200, 3000, 4000, 5500, 99999];
    return thresholds[Math.min(level - 1, 9)];
}

function getPointsForCurrentLevel(level) {
    const thresholds = [0, 100, 300, 600, 1000, 1500, 2200, 3000, 4000, 5500];
    return thresholds[Math.min(level - 1, 9)];
}

// ========================================
//  FIREBASE HELPER FUNCTIONS
//  Access window.fbDb and window.currentUser
//  set by dashboard.html's inline script
// ========================================

function getFirestore() {
    return window.fbDb || null;
}

function getCurrentUserId() {
    return window.currentUser?.uid || null;
}

function getUserProfile() {
    return window.userProfile || null;
}

// Save hero points to Firestore
async function savePointsToFirestore(newTotal) {
    const db = getFirestore();
    const uid = getCurrentUserId();
    if (!db || !uid) return;

    try {
        await db.collection('users').doc(uid).update({
            heroPoints: newTotal,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        // Also update local cache
        if (window.userProfile) window.userProfile.heroPoints = newTotal;
        console.log('[Firebase] Points saved:', newTotal);
    } catch (err) {
        console.error('[Firebase] Error saving points:', err);
    }
}

// Increment rescue count
async function incrementRescueCount() {
    const db = getFirestore();
    const uid = getCurrentUserId();
    if (!db || !uid) return;

    try {
        await db.collection('users').doc(uid).update({
            rescueCount: firebase.firestore.FieldValue.increment(1),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        if (window.userProfile) window.userProfile.rescueCount = (window.userProfile.rescueCount || 0) + 1;

        // Update UI
        const rescuesEl = document.getElementById('stat-rescues');
        if (rescuesEl) rescuesEl.textContent = window.userProfile.rescueCount;

        console.log('[Firebase] Rescue count incremented');
    } catch (err) {
        console.error('[Firebase] Error incrementing rescues:', err);
    }
}

// Log SOS event to Firestore (UPDATED - now accepts location)
async function logSOSEvent(emergencyType, location = null) {
    const db = getFirestore();
    const uid = getCurrentUserId();
    if (!db || !uid) return null;

    try {
        const docRef = await db.collection('sos_events').add({
            userId: uid,
            userName: window.userProfile?.fullName || 'Unknown',
            emergencyType: emergencyType || 'general',
            status: 'triggered',
            location: location,           // {lat, lng} or null
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            resolvedAt: null,
            verifiedAsReal: null
        });
        console.log('[Firebase] SOS event logged:', docRef.id);
        return docRef.id;
    } catch (err) {
        console.error('[Firebase] Error logging SOS:', err);
        return null;
    }
}

// Update SOS event status
async function updateSOSEvent(docId, updates) {
    const db = getFirestore();
    if (!db || !docId) return;

    try {
        await db.collection('sos_events').doc(docId).update({
            ...updates,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        console.log('[Firebase] SOS event updated:', docId);
    } catch (err) {
        console.error('[Firebase] Error updating SOS:', err);
    }
}

// Log a help action to Firestore
async function logHelpAction(actionType, details) {
    const db = getFirestore();
    const uid = getCurrentUserId();
    if (!db || !uid) return;

    try {
        await db.collection('help_actions').add({
            userId: uid,
            userName: window.userProfile?.fullName || 'Unknown',
            actionType: actionType, // 'accepted', 'rejected', 'requested'
            details: details || {},
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        console.log('[Firebase] Help action logged:', actionType);
    } catch (err) {
        console.error('[Firebase] Error logging help action:', err);
    }
}

// ---- Web Audio API for Sound Effects ----
function getAudioContext() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return audioCtx;
}
function playTone(frequency, duration, type = 'sine', volume = 0.15) {
    try {
        const ctx = getAudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(frequency, ctx.currentTime);
        gain.gain.setValueAtTime(volume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + duration);
    } catch (e) { /* Audio not supported */ }
}
function playSOSSound() {
    playTone(880, 0.15, 'square', 0.1);
    setTimeout(() => playTone(880, 0.15, 'square', 0.1), 200);
    setTimeout(() => playTone(880, 0.15, 'square', 0.1), 400);
    setTimeout(() => playTone(660, 0.3, 'square', 0.1), 650);
    setTimeout(() => playTone(660, 0.3, 'square', 0.1), 1000);
    setTimeout(() => playTone(660, 0.3, 'square', 0.1), 1350);
    setTimeout(() => playTone(880, 0.15, 'square', 0.1), 1700);
    setTimeout(() => playTone(880, 0.15, 'square', 0.1), 1900);
    setTimeout(() => playTone(880, 0.15, 'square', 0.1), 2100);
}
function playRingSound() {
    let i = 0;
    const ringInterval = setInterval(() => {
        if (i >= 8) { clearInterval(ringInterval); return; }
        playTone(800 + (i % 2) * 200, 0.12, 'sine', 0.08);
        i++;
    }, 250);
    return ringInterval;
}
function playSuccessSound() {
    playTone(523, 0.15, 'sine', 0.08);
    setTimeout(() => playTone(659, 0.15, 'sine', 0.08), 150);
    setTimeout(() => playTone(784, 0.25, 'sine', 0.08), 300);
}
function playAlertSound() {
    playTone(440, 0.2, 'triangle', 0.08);
    setTimeout(() => playTone(520, 0.2, 'triangle', 0.08), 250);
}

// ---- ALERTS SYSTEM (REAL from Firestore) ----
let liveAlertsListener = null;

function initAlertsSystem() {
    const db = getFirestore();

    // ✅ CRITICAL: Check BOTH Firestore AND user auth are ready
    if (!db || !window.currentUser || !window.currentUser.uid) {
        console.log('[Alerts] ⏳ Waiting for auth...');
        setTimeout(initAlertsSystem, 1000);
        return;
    }

    // Unsubscribe from old listener first (allows restarting if it crashed)
    if (liveAlertsListener) {
        console.log('[Alerts] 🧹 Cleaning old listener');
        liveAlertsListener();
        liveAlertsListener = null;
    }

    console.log('[Alerts] ✅ Starting GLOBAL real-time listener for all live alerts...');
    console.log('[Alerts] DEBUG: Firestore ready, user:', window.currentUser.uid);

    // 🔥 FIXED: Now listening to ALL active alerts regardless of screen
    liveAlertsListener = db.collection('sos_events')
        .where('status', 'in', ['triggered', 'accepted', 'confirmed'])
        .orderBy('createdAt', 'desc')
        .onSnapshot((snapshot) => {

            console.log('[Alerts] ✅ Listener fired! Got', snapshot.size, 'active alerts from Firestore');

            if (snapshot.empty) {
                console.log('[Alerts] No active alerts');
                // Only update UI if user is on alerts-screen
                if (currentScreen === 'alerts-screen') {
                    const mainCard = document.getElementById('alert-main');
                    if (mainCard) {
                        mainCard.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-secondary);">✓ No active emergencies</div>';
                    }
                    const badge = document.getElementById('alert-count');
                    if (badge) badge.textContent = '0 Active';
                }
                return;
            }

            // ✅ UPDATE UI WHENEVER NEW DATA ARRIVES (real-time sync)
            loadLiveAlerts(snapshot);
            loadPreviousAlerts();

        }, (err) => {
            // ✅ Detailed error handling
            console.error('[Alerts] ❌ ERROR CODE:', err.code);
            console.error('[Alerts] ❌ MESSAGE:', err.message);
            
            if (err.code === 'permission-denied') {
                console.error('[Alerts] 🔒 FIRESTORE RULES ARE BLOCKING READS');
                console.log('%c=== FIX THESE FIRESTORE SECURITY RULES ===', 'color: red; font-weight: bold; font-size: 14px');
                console.log('Go to https://console.firebase.google.com');
                console.log('Firestore Database → Security Rules');
                console.log('Copy & paste this:');
                console.log(`rules_version = "2";
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read: if request.auth != null;
      allow write: if request.auth.uid == resource.data.userId;
    }
  }
}`);
                showToast('⚠️ Permission denied - update Firestore Rules', 'error', 6000);
                return;
            } else if (err.code === 'unavailable') {
                console.log('[Alerts] 🌐 Firestore unavailable, retrying...');
                setTimeout(() => initAlertsSystem(), 3000);
            } else {
                console.log('[Alerts] ⚡ Error code ' + err.code + ', retrying...');
                liveAlertsListener = null;
                setTimeout(() => initAlertsSystem(), 2000);
            }
        });
}

function loadLiveAlerts(snapshot) {
    console.log('[Alerts] Loading live alerts:', snapshot.size);
    
    if (snapshot.empty) {
        // No live alerts
        const mainCard = document.getElementById('alert-main');
        if (mainCard) {
            mainCard.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-secondary);">✓ No active emergencies</div>';
        }
        const badge = document.getElementById('alert-count');
        if (badge) badge.textContent = '0 Active';
        return;
    }

    const alerts = [];
    snapshot.forEach(doc => {
        alerts.push({ id: doc.id, ...doc.data() });
    });

    const alert = alerts[0]; // Most recent
    if (!alert) return;

    // Determine emoji based on emergency type
    const emojiMap = {
        'medical': '❤️',
        'fire': '🔥',
        'accident': '🚗',
        'general': '⚠️'
    };
    const emoji = emojiMap[alert.emergencyType] || '🚨';

    // Format location and time
    const createdTime = alert.createdAt?.toDate?.() || new Date();
    const now = new Date();
    const diffSeconds = Math.floor((now - createdTime) / 1000);
    const timeStr = diffSeconds < 60 ? 'Just now' : `${Math.floor(diffSeconds / 60)} min ago`;

    // FIXED: Show real {lat,lng} nicely
    let displayLoc = 'Your location';
    if (alert.location && typeof alert.location === 'object' && 'lat' in alert.location) {
        displayLoc = `${alert.location.lat.toFixed(3)}, ${alert.location.lng.toFixed(3)}`;
    } else if (alert.location) {
        displayLoc = alert.location;
    }

    // Update main alert card
    const mainCard = document.getElementById('alert-main');
    if (mainCard) {
        mainCard.innerHTML = `
            <div class="alert-urgency">${alert.status === 'confirmed' ? 'CONFIRMED' : 'CRITICAL'}</div>
            <div class="alert-header">
                <div>
                    <div class="alert-type">${emoji} ${alert.emergencyType?.toUpperCase() || 'EMERGENCY'}</div>
                    <div class="distance">${displayLoc}</div>
                    <div class="location">Bengaluru • Near you • ${timeStr}</div>
                </div>
                <div class="doctor-avatar">
                    <span>${alert.status === 'confirmed' ? '🏃' : '🚨'}</span>
                </div>
            </div>
            <div class="alert-progress-bar">
                <div class="alert-progress-fill" id="alert-timer-bar" style="width: 100%"></div>
            </div>
            <div class="alert-timer-text">Response needed in <span id="alert-countdown">60</span>s</div>
            <div class="alert-buttons">
                <button class="btn-accept touch-target" id="btn-accept" data-sos-id="${alert.id}">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>
                    ACCEPT HELP
                </button>
                <button class="btn-reject touch-target" id="btn-reject" data-sos-id="${alert.id}">PASS</button>
            </div>
        `;

        // ✅ ATTACH EVENT LISTENERS AFTER DOM UPDATE
        const acceptBtn = mainCard.querySelector('#btn-accept');
        const rejectBtn = mainCard.querySelector('#btn-reject');
        
        if (acceptBtn) {
            acceptBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const sosId = acceptBtn.getAttribute('data-sos-id');
                console.log('[Alerts] Accept button clicked, SOS ID:', sosId);
                acceptHelp(sosId);
            });
        }
        
        if (rejectBtn) {
            rejectBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const sosId = rejectBtn.getAttribute('data-sos-id');
                console.log('[Alerts] Reject button clicked, SOS ID:', sosId);
                rejectHelp(sosId);
            });
        }
    }

    // Update badge
    const badge = document.getElementById('alert-count');
    if (badge) badge.textContent = `${alerts.length} Active`;

    // Start countdown
    startAlertCountdown();
}

async function loadPreviousAlerts() {
    const db = getFirestore();
    if (!db) return;

    try {
        const snapshot = await db.collection('sos_events')
            .where('status', 'in', ['resolved', 'false_alarm', 'expired'])
            .orderBy('createdAt', 'desc')
            .limit(5)
            .get();

        console.log('[Alerts] Previous alerts:', snapshot.size);

        const pastContainer = document.querySelector('#alerts-screen .screen-scroll');
        if (!pastContainer) return;

        // Remove old past cards
        document.querySelectorAll('[id^="past-alert-"]').forEach(el => el.remove());

        // If no previous alerts, hide the divider
        if (snapshot.empty) {
            const divider = pastContainer.querySelector('.section-divider');
            if (divider) divider.style.display = 'none';
            return;
        }

        // Show divider with count
        let divider = pastContainer.querySelector('.section-divider');
        if (!divider) {
            divider = document.createElement('div');
            divider.className = 'section-divider';
            pastContainer.appendChild(divider);
        }
        divider.innerHTML = `<span>Previous alerts • ${snapshot.size} today</span>`;
        divider.style.display = 'block';

        // Add previous alert cards
        const alerts = [];
        snapshot.forEach(doc => {
            alerts.push({ id: doc.id, ...doc.data() });
        });

        alerts.forEach((alert, index) => {
            const emojiMap = {
                'medical': '❤️',
                'fire': '🔥',
                'accident': '🚗',
                'general': '⚠️'
            };
            const emoji = emojiMap[alert.emergencyType] || '⚠️';
            
            const createdTime = alert.createdAt?.toDate?.() || new Date();
            const now = new Date();
            const diffMs = now - createdTime;
            const diffMins = Math.floor(diffMs / 60000);
            const diffHours = Math.floor(diffMs / 3600000);
            const timeStr = diffMins < 60 ? `${diffMins} min ago` : `${diffHours} hr ago`;

            const statusText = alert.status === 'resolved' ? '✓ Resolved' : alert.status === 'false_alarm' ? 'False Alarm' : 'Expired';
            const statusClass = alert.status === 'resolved' ? 'resolved' : alert.status === 'false_alarm' ? 'false-alarm' : 'expired';

            const card = document.createElement('div');
            card.className = 'past-card card';
            card.id = `past-alert-${index + 1}`;
            card.innerHTML = `
                <span class="past-emoji">${emoji}</span>
                <div class="past-info">
                    <div class="past-title">${alert.emergencyType?.toUpperCase() || 'Emergency'}</div>
                    <div class="past-time">${timeStr}</div>
                </div>
                <span class="past-status ${statusClass}">${statusText}</span>
            `;
            pastContainer.appendChild(card);
        });

    } catch (err) {
        console.error('[Alerts] Error loading previous alerts:', err);
    }
}

function startAlertCountdown() {
    let countdown = 60;
    const countdownEl = document.getElementById('alert-countdown');
    const timerBar = document.getElementById('alert-timer-bar');
    
    const interval = setInterval(() => {
        countdown--;
        if (countdownEl) countdownEl.textContent = countdown;
        if (timerBar) timerBar.style.width = `${(countdown / 60) * 100}%`;
        
        if (countdown <= 0) {
            clearInterval(interval);
            // Auto-pass after 60 seconds
            const rejectBtn = document.getElementById('btn-reject');
            if (rejectBtn) rejectBtn.click();
        }
    }, 1000);
}

async function acceptHelp(sosId) {
    console.log('[Help] 👤 Accepting SOS:', sosId);

    const db = getFirestore();
    const currentUser = window.currentUser;

    // ✅ Basic checks
    if (!db || !currentUser || !currentUser.uid) {
        console.error("❌ User not authenticated");
        showToast('⚠️ Not logged in', 'error', 2000);
        return;
    }

    if (!sosId || typeof sosId !== 'string') {
        console.error('[Help] ❌ Invalid SOS ID:', sosId);
        showToast('❌ Invalid SOS ID', 'error', 2000);
        return;
    }

    console.log("🔥 UID:", currentUser.uid);
    console.log("🔥 SOS ID:", sosId);

    try {
        const sosRef = db.collection('sos_events').doc(sosId);

        // ✅ STEP 1: Ensure document exists
        const sosSnap = await sosRef.get();

        if (!sosSnap.exists) {
            console.error("❌ SOS NOT FOUND:", sosId);
            showToast("❌ SOS not ready yet", "error");
            return;
        }

        console.log("✅ SOS exists, proceeding...");

        // ✅ STEP 2: Log help action
        const helpAction = {
            sosId: sosId,
            helperId: currentUser.uid,
            helperName: window.userProfile?.fullName || 'Helper',
            helperPhone: currentUser.phoneNumber || 'Unknown',
            action: 'accepted',
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            status: 'active'
        };

        const helpRef = await db.collection('help_actions').add(helpAction);
        console.log('[Help] ✅ help_actions added:', helpRef.id);

        // ✅ STEP 3: Update SOS safely
        await sosRef.update({
            status: 'accepted',
            acceptedBy: currentUser.uid,
            acceptedAt: firebase.firestore.FieldValue.serverTimestamp(),
            helperName: window.userProfile?.fullName || 'Helper'
        });

        console.log('[Help] ✅ SOS updated successfully');

        // ✅ STEP 4: Log user action (safe)
        try {
            await db.collection('users')
                .doc(currentUser.uid)
                .collection('actions')
                .add({
                    type: 'help_accepted',
                    sosId: sosId,
                    timestamp: firebase.firestore.FieldValue.serverTimestamp()
                });

            console.log('[Help] ✅ user action logged');
        } catch (subErr) {
            console.warn('[Help] ⚠️ user action failed (non-critical):', subErr);
        }

        // ✅ SUCCESS UI
        playSuccessSound();
        showToast('✅ Help accepted! Heading to location...', 'success', 3000);

        setTimeout(() => loadPreviousAlerts(), 500);

    } catch (err) {
        console.error('[Help] ❌ FINAL ERROR:', err.code, err.message);

        if (err.code === 'permission-denied') {
            showToast('⚠️ Permission denied (rules/auth issue)', 'error', 2500);
        } else if (err.code === 'not-found') {
            showToast('❌ SOS not found', 'error', 2000);
        } else {
            showToast('❌ Error: ' + err.message, 'error', 2000);
        }
    }
}

async function rejectHelp(sosId) {
    console.log('[Help] 👤 Rejecting SOS:', sosId);
    
    const db = getFirestore();
    const currentUser = window.currentUser;
    
    if (!db || !currentUser) return;
    
    // ✅ VALIDATE SOS ID
    if (!sosId || typeof sosId !== 'string') {
        console.error('[Help] ❌ Invalid SOS ID:', sosId);
        return;
    }

    try {
        // Log rejection with SERVER TIMESTAMP
        const helpAction = {
            sosId: sosId,
            helperId: currentUser.uid,
            helperName: window.userProfile?.fullName || 'Helper',
            action: 'rejected',
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        
        const ref = await db.collection('help_actions').add(helpAction);
        console.log('[Help] ✅ Rejection logged:', ref.id);
        
        // Don't update SOS status - leave for next helper
        showToast('⏭️ Alert passed to next helper', 'info', 2000);
        
    } catch (err) {
        console.error('[Help] ❌ Error rejecting:', err.code, err.message);
    }
}

// ---- Screen Navigation (modified to handle alerts + map) ----
function showScreen(screenId) {
    if (screenId === currentScreen) return;
    const prevScreen = document.getElementById(currentScreen);
    const nextScreen = document.getElementById(screenId);
    if (prevScreen) {
        prevScreen.style.opacity = '0';
        prevScreen.style.transform = 'translateY(-8px) scale(0.98)';
        setTimeout(() => {
            prevScreen.classList.remove('active');
            prevScreen.style.opacity = '';
            prevScreen.style.transform = '';
        }, 200);
    }
    setTimeout(() => {
        if (nextScreen) nextScreen.classList.add('active');
        currentScreen = screenId;
        updateNavActive(screenId);
    }, 150);

    // ✅ FIXED: Alerts listener already initialized globally on page load
    // Just refresh the display when switching to alerts screen
    if (screenId === 'alerts-screen') {
        // Don't re-initialize the listener - it's already listening globally
        // Just ensure the display is updated
        startAlertCountdown();
        playAlertSound();
    }

    // ===== MAP SCREEN HANDLING =====
    if (screenId === 'map-screen') {
        // Initialize map system when user views map (after Firestore is ready)
        initMapSystem();
        setTimeout(() => {
            if (map) {
                map.invalidateSize();
                const center = map.getCenter();
                map.setView(center, map.getZoom());
            }
        }, 250);
    }
}
function updateNavActive(screenId) {
    const navMap = {
        'home-screen': 'nav-home',
        'alerts-screen': 'nav-alerts',
        'map-screen': 'nav-map',
        'profile-screen': 'nav-profile'
    };
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
    const activeNav = document.getElementById(navMap[screenId]);
    if (activeNav) {
        activeNav.classList.add('active');
        activeNav.style.transform = 'scale(0.85)';
        setTimeout(() => { activeNav.style.transform = ''; }, 150);
    }
}

// ---- SOS HOLD-TO-ACTIVATE SYSTEM ----
function initSOSButton() {
    const btn = document.getElementById('sos-btn');
    if (!btn) return;
    let holdStart = 0;
    btn.addEventListener('mousedown', startSOSHold);
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); startSOSHold(); });
    btn.addEventListener('mouseup', cancelSOSHold);
    btn.addEventListener('mouseleave', cancelSOSHold);
    btn.addEventListener('touchend', cancelSOSHold);
    btn.addEventListener('touchcancel', cancelSOSHold);

    function startSOSHold() {
        if (sosActive) return;
        holdStart = Date.now();
        sosHoldProgress = 0;
        playTone(220, 0.1, 'sine', 0.05);
        const subLabel = document.getElementById('sos-sublabel');
        const label = document.getElementById('sos-label');
        updateSosRingProgress(0);
        sosProgressInterval = setInterval(() => {
            const elapsed = Date.now() - holdStart;
            sosHoldProgress = Math.min(elapsed / 3000, 1);
            updateSosRingProgress(sosHoldProgress);
            const remaining = Math.ceil(3 - (elapsed / 1000));
            if (subLabel && remaining > 0) {
                subLabel.textContent = `HOLD ${remaining}...`;
                subLabel.style.opacity = '1';
            }
            if (elapsed > 1000 && elapsed < 1050) playTone(330, 0.1, 'sine', 0.06);
            if (elapsed > 2000 && elapsed < 2050) playTone(440, 0.1, 'sine', 0.07);
            btn.style.transform = `scale(${1 + sosHoldProgress * 0.12})`;
            if (sosHoldProgress >= 1) {
                clearInterval(sosProgressInterval);
                triggerSOS();
            }
        }, 30);
    }

    function cancelSOSHold() {
        if (sosProgressInterval) {
            clearInterval(sosProgressInterval);
            sosProgressInterval = null;
        }
        if (!sosActive) {
            const btnEl = document.querySelector('.sos-button');
            const subLabel = document.getElementById('sos-sublabel');
            if (btnEl) btnEl.style.transform = '';
            if (subLabel) {
                subLabel.textContent = 'HOLD FOR 3 SEC';
                subLabel.style.opacity = '';
            }
            updateSosRingProgress(0);
            if (sosHoldProgress > 0.1 && sosHoldProgress < 1) {
                showToast('Hold for 3 seconds to activate SOS', 'info', 1500);
            }
            sosHoldProgress = 0;
        }
    }
}
function updateSosRingProgress(progress) {
    const rings = document.querySelectorAll('.sos-ring');
    rings.forEach((ring, i) => {
        if (progress > 0) {
            ring.style.borderColor = `rgba(239, 68, 68, ${0.15 + progress * 0.4})`;
            ring.style.borderWidth = `${1 + progress * 2}px`;
        } else {
            ring.style.borderColor = '';
            ring.style.borderWidth = '';
        }
    });
}

// ---- SOS TRIGGER (UPDATED - now uses real geolocation) ----
function triggerSOS() {
    if (sosActive) return;
    sosActive = true;
    isEmergencyActive = true;
    const btn = document.querySelector('.sos-button');
    const label = document.getElementById('sos-label');
    const subLabel = document.getElementById('sos-sublabel');
    playSOSSound();
    btn.classList.add('triggered');
    label.textContent = '✓';
    subLabel.textContent = 'SOS SENT';
    btn.style.transform = 'scale(1.15)';
    setTimeout(() => { btn.style.transform = ''; }, 250);
    spawnParticles(btn);
    const frame = document.getElementById('phone-frame');
    frame.classList.add('emergency-pulse');
    const typeMsg = selectedEmergencyType ? ` • ${selectedEmergencyType.toUpperCase()} emergency` : '';
    
    // Get real location + log SOS
    const emergencyType = selectedEmergencyType || 'general';
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                const loc = { lat: position.coords.latitude, lng: position.coords.longitude };
                logSOSEvent(emergencyType, loc).then(docId => {
                    if (docId) currentSOSDocId = docId;
                });
            },
            (err) => {
                console.warn('[Geolocation] Failed, falling back:', err);
                logSOSEvent(emergencyType, null).then(docId => {
                    if (docId) currentSOSDocId = docId;
                });
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    } else {
        logSOSEvent(emergencyType, null).then(docId => {
            if (docId) currentSOSDocId = docId;
        });
    }
    
    showToast(`🚨 SOS SENT! Verifying situation...${typeMsg}`, 'info', 3000);
    setTimeout(() => showToast('🔍 Scanning for nearby helpers...', 'info', 2500), 2000);
    setTimeout(() => initiateVerificationCall(), 4500);
}
function resetSOS() {
    // Clear voice emergency timer if active
    if (voiceEmergencyTimer) {
        clearTimeout(voiceEmergencyTimer);
        voiceEmergencyTimer = null;
    }
    sosActive = false;
    isEmergencyActive = false;
    const btn = document.querySelector('.sos-button');
    const label = document.getElementById('sos-label');
    const subLabel = document.getElementById('sos-sublabel');
    const frame = document.getElementById('phone-frame');
    if (btn) {
        btn.classList.remove('triggered');
        btn.style.transform = '';
    }
    if (label) label.textContent = 'SOS';
    if (subLabel) subLabel.textContent = 'HOLD FOR 3 SEC';
    if (frame) frame.classList.remove('emergency-pulse');
    updateSosRingProgress(0);
}

// ---- PARTICLE SYSTEM ----
function spawnParticles(sourceEl) {
    const container = document.getElementById('main-content');
    const rect = sourceEl.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const cx = rect.left + rect.width / 2 - containerRect.left;
    const cy = rect.top + rect.height / 2 - containerRect.top;
    for (let i = 0; i < 24; i++) {
        const particle = document.createElement('div');
        particle.className = 'sos-particle';
        const angle = (Math.PI * 2 * i) / 24;
        const distance = 80 + Math.random() * 120;
        const tx = Math.cos(angle) * distance;
        const ty = Math.sin(angle) * distance;
        const size = 3 + Math.random() * 5;
        const hue = Math.random() > 0.5 ? '0' : '30';
        particle.style.cssText = `
            left: ${cx}px; top: ${cy}px;
            width: ${size}px; height: ${size}px;
            --tx: ${tx}px; --ty: ${ty}px;
            background: hsl(${hue}, 100%, ${55 + Math.random() * 20}%);
        `;
        container.appendChild(particle);
        setTimeout(() => particle.remove(), 1000);
    }
}

// ---- VERIFICATION CALL SYSTEM (In-App UI) ----
function initiateVerificationCall() {
    const teamMembers = [
        { name: "Emergency Operator Rahul", role: "Control Room", icon: "🎧" },
        { name: "Dr. Meera Sharma", role: "Emergency Medicine", icon: "👩‍⚕️" },
        { name: "Rescue Lead Arjun", role: "Rapid Response Team", icon: "🦺" },
        { name: "Paramedic Kavitha", role: "First Responder", icon: "🚑" }
    ];
    const caller = teamMembers[Math.floor(Math.random() * teamMembers.length)];
    showCallScreen(caller);
}
function showCallScreen(caller) {
    const callScreen = document.getElementById('call-screen');
    const callerIcon = document.getElementById('call-icon');
    const callerName = document.getElementById('call-name');
    const callerRole = document.getElementById('call-role');
    const callTimer = document.getElementById('call-timer');

    callerIcon.textContent = caller.icon;
    callerName.textContent = caller.name;
    callerRole.textContent = caller.role;
    callTimer.textContent = 'Incoming verification call...';
    callScreen.classList.remove('hidden');

    // 🔔 VIBRATION BUZZ — Crazy buzzing pattern on incoming call
    let buzzerInterval = null;
    function startBuzz() {
        const buzzPattern = [100, 50, 100, 50, 150, 50, 100]; // Crazy vibration pattern
        buzzerInterval = setInterval(() => {
            buzzPattern.forEach((duration, index) => {
                setTimeout(() => {
                    if (navigator.vibrate) navigator.vibrate(duration);
                }, index * 60);
            });
        }, 500); // Repeat buzz every 500ms
    }
    startBuzz();
    callScreen.dataset.buzzerInterval = buzzerInterval;

    // Play ring sound
    const ringId = playRingSound();

    // Ringing visual for first 3 seconds
    let callTime = 0;
    const timerInterval = setInterval(() => {
        callTime++;
        if (callTime <= 3) {
            callTimer.textContent = `Ringing... (${3 - callTime}s)`;
        }
    }, 1000);

    // Store IDs
    callScreen.dataset.ringId = ringId;
    callScreen.dataset.timerId = timerInterval;

    // 🔥 FIXED: AUTO EMERGENCY TIMER (10 sec) – now properly scoped inside the function
    let responseTime = 10;
    const autoInterval = setInterval(() => {
        responseTime--;
        const ct = document.getElementById('call-timer');
        if (ct) ct.textContent = `⚠️ Auto-confirming in ${responseTime}s...`;

        if (responseTime <= 0) {
            clearInterval(autoInterval);
            if (sosActive) {
                const ct2 = document.getElementById('call-timer');
                if (ct2) ct2.textContent = '🚨 No response — assuming emergency!';

                // Clean up all intervals including buzzer
                if (callScreen.dataset.ringId) clearInterval(parseInt(callScreen.dataset.ringId));
                if (callScreen.dataset.timerId) clearInterval(parseInt(callScreen.dataset.timerId));
                if (callScreen.dataset.buzzerInterval) clearInterval(parseInt(callScreen.dataset.buzzerInterval));
                if (navigator.vibrate) navigator.vibrate(0);

                setTimeout(() => {
                    document.getElementById('call-screen').classList.add('hidden');
                    handleRealEmergency();
                }, 1000);
            }
        }
    }, 1000);

    callScreen.dataset.autoId = autoInterval;
}

function answerCall(isEmergency) {
    const callScreen = document.getElementById('call-screen');
    const callTimer = document.getElementById('call-timer');

    // FIXED: Clean up ALL intervals including buzzer
    if (callScreen.dataset.ringId) clearInterval(parseInt(callScreen.dataset.ringId));
    if (callScreen.dataset.timerId) clearInterval(parseInt(callScreen.dataset.timerId));
    if (callScreen.dataset.autoId) clearInterval(parseInt(callScreen.dataset.autoId));
    if (callScreen.dataset.buzzerInterval) clearInterval(parseInt(callScreen.dataset.buzzerInterval));

    // Stop all vibrations
    if (navigator.vibrate) navigator.vibrate(0);

    if (isEmergency) {
        callTimer.textContent = '📡 Connected — Dispatching help...';
        playSuccessSound();
        setTimeout(() => {
            callScreen.classList.add('hidden');
            handleRealEmergency();
        }, 1500);
    } else {
        callTimer.textContent = '⚠️ False alarm logged. Stay safe!';
        playTone(300, 0.3, 'sine', 0.06);
        setTimeout(() => {
            callScreen.classList.add('hidden');
            handleFalseAlarm();
        }, 1200);
    }
}

// ---- RESPONSE HANDLING ----
function handleRealEmergency() {
    // Clear voice emergency timer (requirement 6)
    if (voiceEmergencyTimer) {
        clearTimeout(voiceEmergencyTimer);
        voiceEmergencyTimer = null;
    }

    showToast('🚨 Emergency confirmed! Dispatching help...', 'success', 3000);
    playSuccessSound();

    // Update SOS event in Firestore
    updateSOSEvent(currentSOSDocId, {
        status: 'confirmed',
        verifiedAsReal: true
    });

    // SMART ROUTING: Critical medical emergencies → Ambulance | Others → Nearby helpers
    const isCriticalMedical = selectedEmergencyType === 'medical';
    
    const stages = isCriticalMedical 
        ? [
            { msg: '🚨 CRITICAL EMERGENCY — Dispatching ambulance...', delay: 2000, type: 'error' },
            { msg: '🏥 Ambulance en route from nearest hospital • ETA 3 min', delay: 4500, type: 'success' },
            { msg: '📞 Emergency hotline notified — Direct care incoming', delay: 7000, type: 'success' },
          ]
        : [
            { msg: '📡 Broadcasting SOS to nearby helpers...', delay: 2000, type: 'info' },
            { msg: '🏃 Helpers responding • Fastest arrival in 2-4 min', delay: 4500, type: 'success' },
            { msg: '🗺️ Live location shared with all responders', delay: 7000, type: 'success' },
          ];

    stages.forEach(stage => {
        setTimeout(() => {
            showToast(stage.msg, stage.type, 2500);
            if (stage.type === 'success') playSuccessSound();
        }, stage.delay);
    });

    setTimeout(() => {
        showScreen('map-screen');
        startLiveETACountdown();
    }, 8000);
    setTimeout(() => resetSOS(), 12000);
}
function handleFalseAlarm() {
    // Clear voice emergency timer (requirement 6)
    if (voiceEmergencyTimer) {
        clearTimeout(voiceEmergencyTimer);
        voiceEmergencyTimer = null;
    }

    showToast('⚠️ False alarm recorded. SOS cancelled.', 'info', 2500);

    // Update SOS event in Firestore
    updateSOSEvent(currentSOSDocId, {
        status: 'false_alarm',
        verifiedAsReal: false,
        resolvedAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    resetSOS();
    setTimeout(() => {
        showToast('⭐ +10 Hero Points for honest reporting!', 'success', 2000);
        animatePointsGain(10);
    }, 3000);
}

// ---- LIVE ETA COUNTDOWN ----
function startLiveETACountdown() {
    const etaEl = document.querySelector('.eta');
    if (!etaEl) return;
    let seconds = 240;
    const etaInterval = setInterval(() => {
        seconds -= Math.floor(Math.random() * 3 + 1);
        if (seconds <= 0) {
            clearInterval(etaInterval);
            etaEl.textContent = 'ARRIVED! • 0 km';
            showToast('🎉 Helper has arrived at your location!', 'success', 4000);
            playSuccessSound();

            // Mark SOS as resolved
            updateSOSEvent(currentSOSDocId, {
                status: 'resolved',
                resolvedAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            setTimeout(() => {
                showToast('⭐ +50 Hero Points earned!', 'success', 2000);
                animatePointsGain(50);
            }, 2000);
            return;
        }
        const min = Math.floor(seconds / 60);
        const sec = seconds % 60;
        const dist = (seconds / 240 * 1.2).toFixed(1);
        etaEl.textContent = `ETA ${min}:${sec.toString().padStart(2, '0')} • ${dist} km`;
    }, 1000);
}

// ---- POINTS ANIMATION (REAL — saves to Firebase) ----
function animatePointsGain(amount) {
    const pointsEl = document.getElementById('hero-points');
    if (!pointsEl) return;
    let current = parseInt(pointsEl.textContent.replace(/,/g, '')) || 0;
    const target = current + amount;
    const step = Math.ceil(amount / 20);
    const interval = setInterval(() => {
        current += step;
        if (current >= target) {
            current = target;
            clearInterval(interval);
        }
        pointsEl.textContent = current.toLocaleString();
    }, 40);

    // SAVE TO FIREBASE (the final value)
    savePointsToFirestore(target);

    // Update level display if level changed
    const newLevel = getLevelFromPoints(target);
    const levelEl = document.querySelector('.level-number');
    if (levelEl) {
        const oldLevel = parseInt(levelEl.textContent);
        if (oldLevel < newLevel) {
            levelEl.textContent = newLevel;
            showToast(`🎉 LEVEL UP! You reached Level ${newLevel}!`, 'success', 3000);
            playSuccessSound();
        } else {
            levelEl.textContent = newLevel;
        }
    }

    // Update progress bar
    const nextLevelPts = getPointsForNextLevel(newLevel);
    const currLevelPts = getPointsForCurrentLevel(newLevel);
    const ptsInLevel = target - currLevelPts;
    const ptsNeeded = nextLevelPts - currLevelPts;
    const progressPct = Math.min((ptsInLevel / ptsNeeded) * 100, 100);
    const fillEl = document.querySelector('.points-fill');
    if (fillEl) fillEl.style.width = progressPct + '%';
    const nextEl = document.querySelector('.points-next');
    if (nextEl) nextEl.textContent = `${nextLevelPts - target} pts to Level ${newLevel + 1}`;
}

// ---- Emergency Type Selection ----
function handleEmergencyType(type) {
    const buttons = document.querySelectorAll('.quick-btn');
    buttons.forEach(btn => btn.classList.remove('selected'));
    if (selectedEmergencyType === type) {
        selectedEmergencyType = null;
        showToast('Emergency type cleared', 'info', 1200);
        return;
    }
    selectedEmergencyType = type;
    playTone(600, 0.1, 'sine', 0.05);
    const btnMap = { 'medical': 'btn-medical', 'fire': 'btn-fire', 'accident': 'btn-accident' };
    const selectedBtn = document.getElementById(btnMap[type]);
    if (selectedBtn) {
        selectedBtn.classList.add('selected');
        selectedBtn.style.transform = 'scale(0.92)';
        setTimeout(() => { selectedBtn.style.transform = ''; }, 180);
    }
    const messages = {
        'medical': '🚑 Medical — Prioritizing doctors & paramedics nearby',
        'fire': '🔥 Fire — Alerting fire rescue teams & evacuation support',
        'accident': '🚗 Accident — Notifying traffic control & emergency responders'
    };
    showToast(messages[type], 'info', 2500);
    const sosBtn = document.querySelector('.sos-button');
    if (sosBtn) {
        const colors = { medical: '#3B82F6', fire: '#F97316', accident: '#EAB308' };
        sosBtn.style.boxShadow = `0 0 0 8px ${colors[type]}30, 0 0 40px ${colors[type]}40`;
        setTimeout(() => { sosBtn.style.boxShadow = ''; }, 2000);
    }
}

// ✅ CORRECT FUNCTIONS ARE USED FROM LINE ~550 - acceptHelp(sosId) and rejectHelp(sosId)
// These take the SOS ID parameter correctly from button onclick attributes

// ---- Alert Countdown ----
function startAlertCountdown() {
    stopAlertCountdown();
    alertTimeLeft = 60;
    const bar = document.getElementById('alert-timer-bar');
    const countdown = document.getElementById('alert-countdown');
    if (bar) {
        bar.style.transition = 'none';
        bar.style.width = '100%';
        requestAnimationFrame(() => { bar.style.transition = 'width 1s linear'; });
    }
    alertCountdownInterval = setInterval(() => {
        alertTimeLeft--;
        if (countdown) countdown.textContent = alertTimeLeft;
        if (bar) bar.style.width = ((alertTimeLeft / 60) * 100) + '%';
        if (alertTimeLeft <= 10 && alertTimeLeft > 0) {
            playTone(440 + (10 - alertTimeLeft) * 50, 0.1, 'triangle', 0.05);
        }
        if (alertTimeLeft <= 0) {
            stopAlertCountdown();
            showToast('⏰ Alert expired — passed to next helper', 'error', 2000);
        }
    }, 1000);
}
function stopAlertCountdown() {
    if (alertCountdownInterval) {
        clearInterval(alertCountdownInterval);
        alertCountdownInterval = null;
    }
}

// ---- Map Actions ----
function showHelperDetail(name, distance, specialty) {
    playTone(500, 0.1, 'sine', 0.05);
    const modal = document.getElementById('helper-modal');
    const nameEl = document.getElementById('helper-name');
    const distEl = document.getElementById('helper-distance');
    const specEl = document.getElementById('helper-specialty');
    if (nameEl) nameEl.textContent = name || 'Dr. Arjun Patel';
    if (distEl) distEl.textContent = (distance || '0.8 km') + ' away';
    if (specEl) specEl.textContent = specialty || 'General Practice';
    if (modal) modal.classList.remove('hidden');
}
function closeHelperModal(event) {
    if (event && event.target.id !== 'helper-modal') return;
    const modal = document.getElementById('helper-modal');
    if (modal) modal.classList.add('hidden');
}

function closeCallScreen() {
    const callScreen = document.getElementById('call-screen');
    if (callScreen) {
        // Clean up all intervals including buzzer
        if (callScreen.dataset.ringId) clearInterval(parseInt(callScreen.dataset.ringId));
        if (callScreen.dataset.timerId) clearInterval(parseInt(callScreen.dataset.timerId));
        if (callScreen.dataset.autoId) clearInterval(parseInt(callScreen.dataset.autoId));
        if (callScreen.dataset.buzzerInterval) clearInterval(parseInt(callScreen.dataset.buzzerInterval));
        
        // Stop all vibrations
        if (navigator.vibrate) navigator.vibrate(0);
        
        // Hide call screen
        callScreen.classList.add('hidden');
    }
}

function requestHelper() {
    closeHelperModal();
    playSuccessSound();
    showToast('🆘 Help request sent! Helper is on the way', 'success', 2500);
}

function buySubscription() {
    playSuccessSound();
    showToast('💳 Premium unlocked! Enjoy extended coverage.', 'success', 2500);
}

// ---- QR Code & AI Popup ----
function showQRCode() {
    playTone(600, 0.08, 'sine', 0.04);
    const modal = document.getElementById('qr-modal');
    if (modal) modal.classList.remove('hidden');
}
function closeQRModal(event) {
    if (event && event.target.id !== 'qr-modal') return;
    const modal = document.getElementById('qr-modal');
    if (modal) modal.classList.add('hidden');
}
function showAIPopup() {
    playAlertSound();
    const popup = document.getElementById('ai-popup');
    const detections = [
        { title: 'AI FALL DETECTION', msg: 'Possible fall detected at your location', icon: '🤸' },
        { title: 'AI HEART RATE ALERT', msg: 'Abnormal heart rate pattern detected', icon: '💓' },
        { title: 'AI CRASH DETECTION', msg: 'Sudden deceleration detected', icon: '💥' },
        { title: 'AI INACTIVITY ALERT', msg: 'No movement detected for 10+ minutes', icon: '⏸️' },
    ];
    const detection = detections[Math.floor(Math.random() * detections.length)];
    const titleEl = popup.querySelector('.ai-title');
    const msgEl = popup.querySelector('.ai-message');
    if (titleEl) titleEl.textContent = detection.title;
    if (msgEl) msgEl.textContent = detection.msg;
    if (popup) popup.classList.remove('hidden');
}
function closeAIPopup(event) {
    if (event && event.target.id !== 'ai-popup') return;
    const popup = document.getElementById('ai-popup');
    if (popup) popup.classList.add('hidden');
}

// ---- RANDOM LIVE EVENTS ----
function startLiveEventSimulator() {
    const events = [
        { msg: '🟢 Dr. Sanjay just came online • 0.5 km away', type: 'info' },
        { msg: '🚑 Ambulance spotted near MG Road', type: 'info' },
        { msg: '📍 3 new helpers joined your area', type: 'success' },
        { msg: '🏥 Apollo Hospital: 12 beds available nearby', type: 'info' },
        { msg: '🩺 Free health checkup camp at Koramangala today', type: 'info' },
        { msg: '🛡️ Community Shield: 98% response rate in your zone', type: 'success' },
    ];
    setInterval(() => {
        if (currentScreen === 'home-screen' && !sosActive && Math.random() > 0.6) {
            const event = events[Math.floor(Math.random() * events.length)];
            showToast(event.msg, event.type, 3000);
        }
    }, 18000);
}

// ---- SHAKE DETECTION ----
function initShakeDetection() {
    let lastX = 0, lastY = 0, lastZ = 0;
    const shakeThreshold = 25;
    if (window.DeviceMotionEvent) {
        window.addEventListener('devicemotion', (e) => {
            const acc = e.accelerationIncludingGravity;
            if (!acc) return;
            const deltaX = Math.abs(acc.x - lastX);
            const deltaY = Math.abs(acc.y - lastY);
            const deltaZ = Math.abs(acc.z - lastZ);
            if (deltaX > shakeThreshold || deltaY > shakeThreshold || deltaZ > shakeThreshold) {
                if (!sosActive) showAIPopup();
            }
            lastX = acc.x; lastY = acc.y; lastZ = acc.z;
        });
    }
    document.addEventListener('keydown', (e) => {
        if ((e.key === 's' || e.key === 'S') && !sosActive) {
            const popup = document.getElementById('ai-popup');
            if (popup && popup.classList.contains('hidden')) showAIPopup();
        }
    });
}

// ---- Toast System ----
let toastTimeout = null;
function showToast(message, type = 'success', timeout = 2400) {
    const toast = document.getElementById('toast');
    const text = document.getElementById('toast-text');
    const icon = document.getElementById('toast-icon');
    if (!toast || !text) return;
    if (toastTimeout) clearTimeout(toastTimeout);
    text.textContent = message;
    toast.className = 'toast';
    if (type === 'error') {
        toast.classList.add('error');
        icon.textContent = '✕';
    } else if (type === 'info') {
        toast.classList.add('info');
        icon.textContent = 'ℹ';
    } else {
        icon.textContent = '✓';
    }
    toast.classList.remove('hidden');
    toast.style.animation = 'none';
    requestAnimationFrame(() => {
        toast.style.animation = 'toastIn 0.4s cubic-bezier(0.34, 1.56, 0.64, 1) forwards';
    });
    toastTimeout = setTimeout(() => {
        toast.style.animation = 'toastOut 0.3s ease forwards';
        setTimeout(() => toast.classList.add('hidden'), 300);
    }, timeout);
}

// ---- Status Bar Clock ----
function updateStatusTime() {
    const timeEl = document.getElementById('status-time');
    if (timeEl) {
        const now = new Date();
        let hours = now.getHours();
        const minutes = now.getMinutes().toString().padStart(2, '0');
        hours = hours % 12 || 12;
        timeEl.textContent = `${hours}:${minutes}`;
    }
}

// ---- Helpers Count (queries Firestore for REAL helpers) ----
async function animateHelpersCount() {
    const countEl = document.getElementById('helpers-count');
    if (!countEl) return;

    // Wait for Firestore to be ready
    let attempts = 0;
    let db = getFirestore();
    while (!db && attempts < 50) {
        await new Promise(resolve => setTimeout(resolve, 100));
        db = getFirestore();
        attempts++;
    }

    if (!db) {
        console.log('[Helpers] Firestore not available, showing default');
        countEl.textContent = '0';
        return;
    }

    try {
        // Query REAL registered helpers from Firestore
        const snapshot = await db.collection('users')
            .where('preferences.registeredHelper', '==', true)
            .get();
        
        const realCount = snapshot.size;
        console.log('[Helpers] Found real helpers:', realCount);
        
        // Display the ACTUAL count from database
        countEl.textContent = realCount;
        countEl.dataset.baseCount = realCount;

        // Still animate small fluctuations for liveliness (within ±5 of real count)
        setInterval(() => {
            if (!countEl) return;
            const current = parseInt(countEl.textContent);
            const base = parseInt(countEl.dataset.baseCount) || realCount;
            const change = Math.floor(Math.random() * 3) - 1;
            const min = Math.max(1, base - 3);
            const max = base + 3;
            const newCount = Math.max(min, Math.min(max, current + change));
            
            countEl.style.transform = 'scale(1.1)';
            countEl.style.color = change > 0 ? 'var(--green)' : change < 0 ? 'var(--red)' : '';
            countEl.textContent = newCount;
            
            setTimeout(() => {
                countEl.style.transform = '';
                countEl.style.color = '';
            }, 400);
        }, 6000);
        
    } catch (err) {
        console.error('[Helpers] Error querying helpers:', err);
        countEl.textContent = '0';
    }
}

// ---- TYPING EFFECT ----
function typeTagline() {
    const tagline = document.querySelector('.tagline');
    if (!tagline) return;
    const phrases = ['CALM IN CHAOS', 'HELP IS NEAR', 'ALWAYS ON GUARD', 'YOUR SAFETY NET'];
    let phraseIndex = 0;
    setInterval(() => {
        phraseIndex = (phraseIndex + 1) % phrases.length;
        const newPhrase = phrases[phraseIndex];
        tagline.style.opacity = '0';
        setTimeout(() => {
            tagline.textContent = newPhrase;
            tagline.style.opacity = '1';
        }, 400);
    }, 6000);
}

// ========================================
//  ALWAYS-ON VOICE DETECTION SYSTEM
//  Hotwords: "doc help", "doctor help"
// ========================================
let voiceEmergencyTimer = null;
let voiceRecognition = null;
let isVoiceListening = false;
let voiceRestartTimeout = null;

function initVoiceDetection() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        console.warn('SpeechRecognition not supported in this browser.');
        updateMicStatus('unsupported');
        return;
    }

    voiceRecognition = new SpeechRecognition();
    voiceRecognition.continuous = true;       // Keep listening continuously
    voiceRecognition.interimResults = true;    // Get results as the user speaks
    voiceRecognition.lang = 'en-IN';          // Set to Indian English
    voiceRecognition.maxAlternatives = 3;     // Check multiple interpretations

    // --- On result: check for hotword ---
    voiceRecognition.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];

            // Check all alternative transcripts
            for (let j = 0; j < result.length; j++) {
                const transcript = result[j].transcript.toLowerCase().trim();
                console.log('[Voice]', result.isFinal ? '✓' : '~', transcript);

                // Update live transcript in UI
                updateVoiceTranscript(transcript, result.isFinal);

                // Hotword detection — fuzzy matching
                if (matchesHotword(transcript)) {
                    console.log('[Voice] 🚨 HOTWORD DETECTED:', transcript);

                    // Prevent double trigger
                    if (!sosActive) {
                        handleVoiceEmergency(transcript);
                    }
                    return;
                }

                // Check for "cancel" voice command
                if (result.isFinal && (transcript.includes('cancel') || transcript.includes('stop') || transcript.includes('false alarm'))) {
                    if (sosActive) {
                        handleFalseAlarm();
                        showToast('🗣️ Voice command: SOS cancelled', 'info', 2000);
                    }
                }
            }
        }
    };

    // --- Auto-restart when recognition stops ---
    voiceRecognition.onend = () => {
        console.log('[Voice] Recognition ended, restarting...');
        isVoiceListening = false;
        updateMicStatus('restarting');

        // Restart after a brief pause to avoid rapid cycling
        if (voiceRestartTimeout) clearTimeout(voiceRestartTimeout);
        voiceRestartTimeout = setTimeout(() => {
            startVoiceListening();
        }, 500);
    };

    // --- Handle errors ---
    voiceRecognition.onerror = (event) => {
        console.warn('[Voice] Error:', event.error);

        if (event.error === 'not-allowed') {
            updateMicStatus('denied');
            showToast('🎤 Microphone permission denied — voice detection disabled', 'error', 3000);
            return; // Don't restart
        }

        if (event.error === 'no-speech') {
            // Normal — just means silence, will auto-restart via onend
            return;
        }

        // For other errors, restart after delay
        updateMicStatus('error');
        if (voiceRestartTimeout) clearTimeout(voiceRestartTimeout);
        voiceRestartTimeout = setTimeout(() => {
            startVoiceListening();
        }, 2000);
    };

    voiceRecognition.onstart = () => {
        isVoiceListening = true;
        updateMicStatus('listening');
        console.log('[Voice] Listening for "doc help"...');
    };

    // Start listening
    startVoiceListening();
}

function startVoiceListening() {
    if (!voiceRecognition) return;
    try {
        voiceRecognition.start();
    } catch (e) {
        // Already started — ignore
        console.log('[Voice] Already running or restarting.');
    }
}

// --- Hotword Matching (fuzzy) ---
function matchesHotword(transcript) {
    const hotwords = [
        'doc help',
        'doctor help',
        'dock help',
        'doc kelp',    // common misheard
        'dark help',
        'dog help',    // common misheard
        'docs help',
        'doctor help me',
        'doc help me',
        'need doctor',
        'help doctor',
        'need help doctor',
    ];

    // Direct match
    for (const hw of hotwords) {
        if (transcript.includes(hw)) return true;
    }

    // Fuzzy: check if both "doc/doctor" AND "help" appear close together
    const hasDoc = /\b(doc|doctor|dock|docs|dok)\b/.test(transcript);
    const hasHelp = /\b(help|kelp|yelp|elp)\b/.test(transcript);

    return hasDoc && hasHelp;
}

// --- Handle voice-triggered emergency ---
function handleVoiceEmergency(transcript) {
    playSOSSound();

    const micEl = document.getElementById('mic-status');
    if (micEl) {
        micEl.classList.add('voice-triggered');
        setTimeout(() => micEl.classList.remove('voice-triggered'), 3000);
    }

    showToast(`🗣️ "${transcript}" detected — Confirming emergency...`, 'info', 3000);

    // Trigger SOS and start 10-second auto-confirm countdown
    setTimeout(() => {
        triggerSOS();
        startVoiceAutoConfirm();
    }, 1200);
}

// ---- VOICE EMERGENCY AUTO-CONFIRM TIMER ----
function startVoiceAutoConfirm() {
    // Prevent duplicate timers
    if (voiceEmergencyTimer) {
        clearTimeout(voiceEmergencyTimer);
        voiceEmergencyTimer = null;
    }

    voiceEmergencyTimer = setTimeout(() => {
        if (sosActive) {
            console.log('[Voice] No user response in 10s — auto-confirming emergency');
            handleRealEmergency();
        }
        voiceEmergencyTimer = null;
    }, 10000);
}

// --- Update mic status indicator in UI ---
function updateMicStatus(status) {
    const micDot = document.getElementById('mic-dot');
    const micLabel = document.getElementById('mic-label');
    const micEl = document.getElementById('mic-status');

    if (!micDot || !micLabel) return;

    switch (status) {
        case 'listening':
            micDot.className = 'mic-dot listening';
            micLabel.textContent = 'Voice active';
            if (micEl) micEl.title = 'Listening for "doc help"...';
            break;
        case 'restarting':
            micDot.className = 'mic-dot restarting';
            micLabel.textContent = 'Reconnecting...';
            break;
        case 'denied':
            micDot.className = 'mic-dot denied';
            micLabel.textContent = 'Mic denied';
            break;
        case 'error':
            micDot.className = 'mic-dot error';
            micLabel.textContent = 'Retrying...';
            break;
        case 'unsupported':
            micDot.className = 'mic-dot unsupported';
            micLabel.textContent = 'Not supported';
            break;
        default:
            micDot.className = 'mic-dot';
            micLabel.textContent = 'Mic off';
    }
}

function updateVoiceTranscript(text, isFinal) {
    const transcriptEl = document.getElementById('voice-transcript');
    if (!transcriptEl) return;

    transcriptEl.textContent = text;
    transcriptEl.style.opacity = isFinal ? '1' : '0.5';

    // Clear after 3 seconds
    clearTimeout(transcriptEl._clearTimer);
    transcriptEl._clearTimer = setTimeout(() => {
        transcriptEl.textContent = '';
    }, 3000);
}

// ========================================
//  REAL-TIME LEAFLET MAP SYSTEM (NEW - FULLY IMPLEMENTED)
// ========================================
function initRealMap() {
    // Auto-inject pulsing CSS
    if (!document.getElementById('pulse-marker-style')) {
        const style = document.createElement('style');
        style.id = 'pulse-marker-style';
        style.textContent = `
            .pulse-marker {
                width: 20px; height: 20px;
                background: #ef4444;
                border-radius: 50%;
                box-shadow: 0 0 0 0 rgba(239,68,68,0.8);
                animation: pulse-animation 1.5s infinite ease-in-out;
            }
            @keyframes pulse-animation {
                0%   { transform: scale(0.9);  opacity: 1; box-shadow: 0 0 0 0 rgba(239,68,68,0.8); }
                50%  { transform: scale(1.35); opacity: 0.85; }
                100% { transform: scale(0.9);  opacity: 1; box-shadow: 0 0 0 18px rgba(239,68,68,0); }
            }
            .sos-marker { filter: drop-shadow(0 0 4px #ef4444); }
        `;
        document.head.appendChild(style);
    }

    map = L.map('real-map').setView([12.9716, 77.5946], 13); // Bengaluru
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
    }).addTo(map);
}

function initMapSystem() {
    const db = getFirestore();
    if (!db || !map) {
        console.log('[Map] Firestore or map not ready, will retry when user navigates');
        return;
    }

    console.log('[Map] Initializing map system');

    // Get user location (default Bengaluru)
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                console.log('[Map] User location:', userLocation);
                updateUserMarker();
                map.setView([userLocation.lat, userLocation.lng], 13);
            },
            (err) => {
                console.log('[Map] Using default location (Bengaluru):', userLocation);
                updateUserMarker();
            }
        );
    } else {
        updateUserMarker();
    }

    // Listen to ACTIVE SOS EVENTS (red emergency markers)
    // First unsubscribe from any previous listener
    if (mapListener) {
        mapListener();
        mapListener = null;
    }
    
    mapListener = db.collection('sos_events')
        .where('status', 'in', ['triggered', 'accepted', 'confirmed'])
        .orderBy('createdAt', 'desc')
        .onSnapshot((snapshot) => {
            console.log('[Map] SOS snapshot received:', snapshot.size);
            snapshot.docChanges().forEach((change) => {
                const id = change.doc.id;
                const data = change.doc.data();

                if (change.type === 'added') {
                    if (data.location?.lat && data.location?.lng) {
                        addSOSMarker(id, data.location.lat, data.location.lng, data);
                    }
                } else if (change.type === 'modified') {
                    updateSOSMarker(id, data);
                } else if (change.type === 'removed') {
                    removeSOSMarker(id);
                }
            });
        }, (err) => {
            console.error('[Map] SOS listener error:', err);
        });

    // Listen to NEARBY HELPERS (blue helper markers)
    // First unsubscribe from any previous listener
    if (helperListener) {
        helperListener();
        helperListener = null;
    }
    
    helperListener = db.collection('users')
        .where('preferences.registeredHelper', '==', true)
        .onSnapshot((snapshot) => {
            console.log('[Map] Helpers snapshot received:', snapshot.size);
            snapshot.docChanges().forEach((change) => {
                const id = change.doc.id;
                const data = change.doc.data();

                if (change.type === 'added' || change.type === 'modified') {
                    if (data.location?.lat && data.location?.lng) {
                        addHelperMarker(id, data.location.lat, data.location.lng, data);
                    }
                } else if (change.type === 'removed') {
                    removeHelperMarker(id);
                }
            });
        }, (err) => {
            console.error('[Map] Helper listener error:', err);
        });
}

function updateUserMarker() {
    if (!map) return;
    
    if (userMarker) map.removeLayer(userMarker);
    
    const icon = L.divIcon({
        className: 'user-location-marker',
        html: `<div style="
            width: 20px; height: 20px; 
            background: #3b82f6; 
            border: 3px solid white;
            border-radius: 50%;
            box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.3);
        "></div>`,
        iconSize: [20, 20],
        iconAnchor: [10, 10]
    });
    
    userMarker = L.marker([userLocation.lat, userLocation.lng], { icon }).addTo(map);
    userMarker.bindPopup('📍 Your Location');
}

function addSOSMarker(id, lat, lng, data) {
    if (markers[id]) return;

    const icon = L.divIcon({
        className: 'sos-marker',
        html: `<div style="
            font-size: 24px;
            text-shadow: 0 0 4px rgba(0,0,0,0.5);
            filter: drop-shadow(0 0 4px #ef4444);
        ">🚨</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15]
    });

    const marker = L.marker([lat, lng], { icon }).addTo(map);
    marker.bindPopup(`
        <strong>${data.emergencyType?.toUpperCase() || 'EMERGENCY'}</strong><br>
        Status: ${data.status.toUpperCase()}<br>
        <small>${new Date(data.createdAt?.toDate?.() || new Date()).toLocaleTimeString()}</small>
    `);

    markers[id] = marker;
    console.log('[Map] Added SOS marker at', lat, lng);
}

function addHelperMarker(id, lat, lng, data) {
    // Don't show current user on the map
    if (id === window.currentUser?.uid) return;
    
    if (helperMarkers[id]) {
        // Update position
        helperMarkers[id].marker.setLatLng([lat, lng]);
        return;
    }

    const icon = L.divIcon({
        className: 'helper-marker',
        html: `<div style="
            font-size: 24px;
            filter: drop-shadow(0 0 2px rgba(0,0,0,0.3));
        ">🚑</div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
    });

    const marker = L.marker([lat, lng], { icon }).addTo(map);
    const distance = calculateDistance(userLocation.lat, userLocation.lng, lat, lng);
    
    marker.bindPopup(`
        <strong>${data.fullName || 'Helper'}</strong><br>
        📍 ${distance.toFixed(1)} km away<br>
        ⭐ ${data.rating || 'N/A'} • ${data.rescueCount || 0} rescues<br>
        <button onclick="selectHelper('${id}', '${data.fullName}', ${distance.toFixed(1)})" class="map-popup-btn">Select</button>
    `, { maxWidth: 200 });

    helperMarkers[id] = { marker, data };
    console.log('[Map] Added helper marker:', data.fullName);
}

function updateSOSMarker(id, data) {
    if (!markers[id]) return;
    const popup = `
        <strong>${data.emergencyType?.toUpperCase() || 'EMERGENCY'}</strong><br>
        Status: ${data.status.toUpperCase()}<br>
        <small>${new Date(data.createdAt?.toDate?.() || new Date()).toLocaleTimeString()}</small>
    `;
    markers[id].getPopup().setContent(popup);
}

function removeSOSMarker(id) {
    if (markers[id]) {
        map.removeLayer(markers[id]);
        delete markers[id];
    }
}

function removeHelperMarker(id) {
    if (helperMarkers[id]) {
        map.removeLayer(helperMarkers[id].marker);
        delete helperMarkers[id];
    }
}

function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = 
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

function selectHelper(helperId, helperName, distance) {
    console.log('[Map] Selected helper:', helperName);
    
    // Update the live banner
    const nameEl = document.getElementById('banner-helper-name');
    const etaEl = document.getElementById('banner-eta');
    
    if (nameEl) nameEl.textContent = helperName;
    if (etaEl) etaEl.textContent = `ETA ${Math.ceil(distance * 2)} min • ${distance.toFixed(1)} km`;
    
    // Show helper detail modal
    showHelperDetail(helperName, distance.toFixed(1) + ' km', 'Verified Helper');
}

function navigateToLocation() {
    // In a real app, this would open navigation app
    const startLat = userLocation.lat;
    const startLng = userLocation.lng;
    const url = `https://www.google.com/maps/search/${startLat},${startLng}`;
    console.log('[Map] Opening navigation:', url);
    // window.open(url, '_blank'); // Uncomment for real navigation
    alert('Navigation to helper location opened');
}

// ---- Initialize ----
window.addEventListener('DOMContentLoaded', () => {
    showScreen('home-screen');
    initSOSButton();
    updateStatusTime();
    setInterval(updateStatusTime, 30000);
    animateHelpersCount();
    typeTagline();
    startLiveEventSimulator();
    initShakeDetection();
    

    // Ensure level functions are globally available for real-time updates
    window.getLevelFromPoints = getLevelFromPoints;
    window.getPointsForNextLevel = getPointsForNextLevel;
    window.getPointsForCurrentLevel = getPointsForCurrentLevel;

    // ✅ DEBUG: Add test data creation function
    window.createTestSOS = async function() {
        const db = getFirestore();
        if (!db) {
            alert('Firestore not ready yet');
            return;
        }
        try {
            const docRef = await db.collection('sos_events').add({
                userId: window.currentUser?.uid || 'test-user-' + Date.now(),
                userName: 'Test User',
                emergencyType: 'medical',
                status: 'triggered',
                location: { lat: 12.9716, lng: 77.5946 },
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                resolvedAt: null,
                verifiedAsReal: null
            });
            console.log('✅ TEST SOS CREATED:', docRef.id);
            console.log('📍 Check the Alerts screen - you should see this immediately!');
            alert('✅ Test SOS created! Alerts should load instantly.');
        } catch (e) {
            console.error('❌ Error creating test SOS:', e);
            alert('❌ ' + e.message);
        }
    };
    console.log('%c💡 DEBUGGING: Type window.createTestSOS() to create a test alert', 'color: blue; font-weight: bold');

    // ✅ ENHANCED test data function with realistic details
    window.createRealisticSOS = async function() {
        const db = getFirestore();
        if (!db) {
            alert('Firestore not ready yet');
            return;
        }
        try {
            // Create a realistic emergency from ~92 min ago
            const pastTime = new Date();
            pastTime.setMinutes(pastTime.getMinutes() - 92);

            const docRef = await db.collection('sos_events').add({
                userId: window.currentUser?.uid || 'test-user-' + Date.now(),
                userName: 'Test User',
                emergencyType: 'general',
                status: 'triggered',
                location: { lat: 13.032, lng: 77.566 }, // Real Bengaluru coordinates
                createdAt: firebase.firestore.Timestamp.fromDate(pastTime),
                resolvedAt: null,
                verifiedAsReal: null
            });
            
            console.log('✅ REALISTIC SOS CREATED:', docRef.id);
            console.log('📍 Location: 13.032, 77.566 (Bengaluru)');
            console.log('⏱️ Created 92 minutes ago');
            console.log('🎯 Go to Alerts screen - it should appear immediately!');
            alert('✅ Realistic test alert created!\n📍 Check the Alerts screen now!');
            
            // Auto-navigate to alerts screen
            setTimeout(() => showScreen('alerts-screen'), 500);
            
        } catch (e) {
            console.error('❌ Error creating test SOS:', e);
            alert('❌ ' + e.message);
        }
    };
    
    console.log('%c✅ NEW: Type window.createRealisticSOS() to create a real-world test alert', 'color: green; font-weight: bold; font-size: 12px');

    // Start voice detection (always-on)
    initVoiceDetection();

    // ✅ CRITICAL FIX: Initialize real-time listeners IMMEDIATELY on page load
    // This ensures alerts sync in real-time for all users, not just when they navigate to alerts-screen
    console.log('[Init] Starting global real-time listeners...');
    initAlertsSystem();
    
    // Initialize map (but don't render yet - wait for user navigation)
    // Map instance needs it for early access to getFirestore()
    const checkMapReady = setInterval(() => {
        if (getFirestore() && !mapInitialized) {
            initRealMap();
            mapInitialized = true;
            clearInterval(checkMapReady);
            console.log('[Init] Map initialized and ready for listeners');
        }
    }, 200);

    // Personalized welcome based on real user name
    const greetUser = () => {
        const name = window.userProfile?.fullName?.split(' ')[0] || 'friend';
        const hour = new Date().getHours();
        let greeting = 'Welcome';
        if (hour < 12) greeting = 'Good morning';
        else if (hour < 17) greeting = 'Good afternoon';
        else greeting = 'Good evening';

        return greeting + `, ${name}`;
    };

    setTimeout(() => showToast(`📍 ${greetUser()}! Location active`, 'info', 2500), 800);
    setTimeout(() => showToast('🎤 Voice detection active — Say "Doc Help" anytime', 'success', 3000), 4200);

    // Show real helper count
    setTimeout(() => {
        const count = document.getElementById('helpers-count')?.textContent || '0';
        showToast(`🛡️ Protected by ${count} verified helpers nearby`, 'success', 2500);
    }, 7500);

    setTimeout(() => {
        if (currentScreen === 'home-screen' && !sosActive) showAIPopup();
    }, 25000);
});

// ========================================
// ✅ CONSOLIDATED AI CHAT & VOICE SYSTEM
// ========================================
// Toggle AI box

function toggleAI() {
    const box = document.getElementById("ai-box");
    if (box) box.style.display = box.style.display === "flex" ? "none" : "flex";
}

window.addEventListener('DOMContentLoaded', function() {
    const aiIcon = document.getElementById("ai-icon");
    if (aiIcon) aiIcon.onclick = toggleAI;
});


// AI speech

function speak(text){

const speech = new SpeechSynthesisUtterance(text);
speech.lang="en-US";

window.speechSynthesis.speak(speech);

}
// AI logic

const aiPresets = [
    { question: 'How do I perform CPR?', keys: ['cpr', 'compressions', 'unconscious'],
      reply: 'Check responsiveness. Call emergency services. Start CPR with chest compressions around 100/min.',
      video: 'https://www.youtube.com/embed/-NodDRTsV88' },
    { question: 'What to do for bleeding?', keys: ['bleeding', 'blood', 'wound', 'cut'],
      reply: 'Apply direct pressure to the wound, elevate if possible, and seek emergency help.',
      video: 'https://www.youtube.com/embed/NxO5LvgqZe0' },
    { question: 'How to help choking?', keys: ['choking', 'heimlich', 'cannot breathe'],
      reply: 'For choking, perform abdominal thrusts. For infants, back blows and chest thrusts. Call emergency services.',
      video: 'https://www.youtube.com/embed/ljL9JcK6RnM' },
    { question: 'How do I treat a burn?', keys: ['burn', 'scald', 'fire'],
      reply: 'Cool with running water for 10 minutes, cover with sterile dressing, and get urgent medical care.',
      video: '' }
];

function askPreset(question){
    document.getElementById('ai-input').value = question;
    askAI(question);
}

function askAI(customQuestion){
    const raw = (customQuestion || document.getElementById('ai-input').value || '').trim();
    const input = raw.toLowerCase();
    const chat = document.getElementById('ai-chat');
    if (!input) {
        showToast('Please type your emergency question.', 'error', 1800);
        return;
    }

    chat.innerHTML += `<p><b>You:</b> ${raw}</p>`;

    const language = document.getElementById('ai-lang')?.value || 'en';
    const dictionary = {
        en: {
            intents: [
                { keys: ['cpr', 'compressions', 'unconscious', 'not breathing', 'pulse'], reply: 'Check responsiveness. Call emergency services. Start CPR with chest compressions around 100/min.', video: 'https://www.youtube.com/embed/-NodDRTsV88' },
                { keys: ['bleeding', 'blood', 'wound', 'cut', 'blood loss', 'gushing'], reply: 'Apply direct pressure to the wound, elevate if possible, and seek emergency help.', video: 'https://www.youtube.com/embed/NxO5LvgqZe0' },
                { keys: ['choking', 'heimlich', 'cannot breathe', 'airway', 'strangling', 'throat blocked'], reply: 'For choking, perform abdominal thrusts. For infants, back blows and chest thrusts. Call emergency services.', video: 'https://www.youtube.com/embed/ljL9JcK6RnM' },
                    { keys: ['burn', 'burns', 'scald', 'heat', 'fire'], reply: 'Cool with running water for 10 minutes, cover with sterile dressing, and get urgent medical care.', video: 'https://www.youtube.com/embed/M4QZJ0I3v4A' },
                { keys: ['fracture', 'broken', 'broken bone', 'sprain', 'twist'], reply: 'Stabilize with a splint, do not move unnecessarily, and transport to a hospital.', video: 'https://www.youtube.com/embed/F6Y7N3KL7jI' },
                { keys: ['stroke', 'face', 'arm', 'speech', 'slurred', 'weak', 'numb'], reply: 'FAST: Face drooping, Arm weakness, Speech difficulty. Time to call emergency services immediately.', video: 'https://www.youtube.com/embed/RJR4YjC95gU' },
                { keys: ['heart attack', 'chest pain', 'pressure', 'heart', 'tightness', 'pain in arm'], reply: 'If possible, sit calmly, call emergency services, and take aspirin if not contraindicated.', video: 'https://www.youtube.com/embed/n1pFihkbnj4' },
                { keys: ['seizure', 'fit', 'shaking', 'uncontrolled'], reply: 'Keep person safe, cushion head, turn on side if possible. Do not restrain. Call emergency services if seizure lasts longer than 5 minutes.', video: 'https://www.youtube.com/embed/lyJcoZbINzE' },
                { keys: ['drowning', 'near drowning', 'water in lungs', 'not breathing in water'], reply: 'Pull out quickly, open airway, start rescue breathing and chest compressions if needed, then get medical help.', video: 'https://www.youtube.com/embed/m8aLCFp2EDM' },
                { keys: ['shock', 'collapse', 'faint', 'pale', 'cold sweat'], reply: 'Keep person lying down, raise legs, keep warm, and seek urgent medical help.', video: 'https://www.youtube.com/embed/F9QpY1vAOVo' },
                { keys: ['allergy', 'anaphylaxis', 'hives', 'swollen throat', 'difficulty breathing'], reply: 'Use epinephrine auto-injector if available and call emergency services immediately.', video: 'https://www.youtube.com/embed/4PS1jLzO7S0' }
            ],
            fallback: 'I can help with CPR, bleeding, choking, burns, fractures, stroke, and heart attack. Please describe your emergency.',
            ttsLang: 'en-US'
        },
        hi: {
            intents: [
                { keys: ['सीपीआर', 'cpr', 'compressions'], reply: 'प्रतिक्रिया देखें। आपातकालीन सेवा को कॉल करें। 100/मिनट की दर से छाती दबाव के साथ CPR शुरू करें।', video: '' },
                { keys: ['खून', 'bleeding', 'घाव'], reply: 'रूख में सीधे दबाव लागू करें, ऊँचा रखें, और आपातकालीन सहायता लें।', video: '' }
            ],
            fallback: 'मैं CPR, रक्तस्राव, घुटन, जलन, फ्रैक्चर, स्ट्रोक और दिल का दौरा में मदद कर सकता हूँ। कृपया आपात स्थिति का वर्णन करें।',
            ttsLang: 'hi-IN'
        },
        es: {
            intents: [
                { keys: ['rcp', 'cpr', 'compresiones'], reply: 'Verifique la respuesta. Llame a emergencias. Comience RCP con compresiones torácicas a 100/min.', video: '' },
                { keys: ['sangrado', 'sangre', 'herida'], reply: 'Aplique presión directa y eleve la zona. Busque ayuda médica urgente.', video: '' }
            ],
            fallback: 'Puedo ayudar con RCP, sangrado, atragantamiento, quemaduras y accidentes. Describe tu situación.',
            ttsLang: 'es-ES'
        },
        fr: {
            intents: [
                { keys: ['rcr', 'cpr', 'compressions'], reply: 'Vérifiez la réactivité. Appelez les secours. Commencez la RCR avec des compressions thoraciques.', video: '' },
                { keys: ['saignement', 'sang', 'blessure'], reply: 'Appliquez une pression directe et surélevez la zone. Cherchez de l’aide médicale.', video: '' }
            ],
            fallback: 'Je peux aider pour RCR, saignement, étouffement, brûlures et accidents. Décrivez votre urgence.',
            ttsLang: 'fr-FR'
        },
        bn: {
            intents: [
                { keys: ['cpr', 'compressions', 'সিপিআর'], reply: 'প্রতিক্রিয়া পরীক্ষা করুন। জরুরি সেবা কল করুন। ছাতি চাপ দিয়ে CPR শুরু করুন।', video: '' },
                { keys: ['রক্তপাত', 'bleeding', 'চোট'], reply: 'সরাসরি চাপে রাখুন এবং উচ্চে তুলুন। জরুরী চিকিৎসা নিন।', video: '' }
            ],
            fallback: 'আমি CPR, রক্তপাত, অ্যালার্ট, পোড়া এবং দুর্ঘটনায় সহায়তা করতে পারি। আপনার পরিস্থিতি বলুন।',
            ttsLang: 'bn-BD'
        }
    };

    const locale = dictionary[language] ? dictionary[language] : dictionary.en;
    const intents = locale.intents;
    const fallback = locale.fallback;
    const ttsLang = locale.ttsLang;

    const normalize = (str) => str.replace(/[\W_]+/g, ' ').trim().toLowerCase();
    const normalizedInput = normalize(input);

    let reply = fallback;
    let video = '';

    // If user clicked preset question, return exact predefined answer
    const matchedPreset = aiPresets.find(p => {
        const normalizedQuestion = normalize(p.question);
        const normalizedKeys = p.keys.map(k => normalize(k));
        return normalizedInput.includes(normalizedQuestion) || normalizedKeys.some(k => normalizedInput.includes(k));
    });

    if (matchedPreset) {
        reply = matchedPreset.reply;
        if (matchedPreset.video) {
            video = `
            <div class="ai-video-title">🎥 Quick safety video</div>
            <div class="ai-video-wrap">
                <iframe src="${matchedPreset.video}" frameborder="0" allowfullscreen></iframe>
            </div>`;
        }
    } else {
        let selected = null;
        for (const intent of intents) {
            for (const key of intent.keys) {
                if (normalizedInput.includes(normalize(key))) {
                    selected = intent;
                    break;
                }
                const keyWords = normalize(key).split(' ');
                const inputWords = normalizedInput.split(' ');
                if (keyWords.some(kw => inputWords.includes(kw))) {
                    selected = intent;
                    break;
                }
            }
            if (selected) break;
        }

        if (selected) {
            reply = selected.reply;
            if (selected.video) {
                video = `
            <div class="ai-video-title">🎥 Quick safety video</div>
            <div class="ai-video-wrap">
                <iframe src="${selected.video}" frameborder="0" allowfullscreen></iframe>
            </div>`;
            }
        }
    }

    const aiMessage = document.createElement('p');
    aiMessage.innerHTML = '<b>AI:</b> <span class="ai-typing"></span>';
    chat.appendChild(aiMessage);

    const typingSpan = aiMessage.querySelector('.ai-typing');
    let i = 0;
    const typingSpeed = 26;
    const typingInterval = setInterval(() => {
        typingSpan.textContent = reply.slice(0, i);
        i++;
        chat.scrollTop = chat.scrollHeight;
        if (i > reply.length) {
            clearInterval(typingInterval);
            const speech = new SpeechSynthesisUtterance(reply);
            speech.lang = ttsLang;
            window.speechSynthesis.speak(speech);
        }
    }, typingSpeed);

    document.getElementById("ai-video").innerHTML = video;
    document.getElementById("ai-input").value = "";

    const observer = new MutationObserver(() => { chat.scrollTop = chat.scrollHeight; });
    observer.observe(aiMessage, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 2000);



}


// Voice input

function startVoice(){
    const selectedLang = document.getElementById('ai-lang')?.value || 'en';
    const speechLangMap = {
        en: 'en-US',
        hi: 'hi-IN',
        es: 'es-ES',
        fr: 'fr-FR',
        bn: 'bn-BD'
    };
    const recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
    recognition.lang = speechLangMap[selectedLang] || 'en-US';
    recognition.start();
    recognition.onresult = function(event){
        const speech = event.results[0][0].transcript;
        document.getElementById('ai-input').value = speech;
        askAI();
    };
    recognition.onerror = function(){
        showToast('Voice input failed. Please type your question.', 'error', 2200);
    };
}
