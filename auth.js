/* ========================================
   Second Life — Auth System
   Firebase Authentication + Firestore
   ======================================== */

// ---- Firebase Config ----
const firebaseConfig = {
    apiKey: "AIzaSyDgOkLCH893MtzSlkCdPNj05xBKF0I3Kw0",
    authDomain: "job-1234-dcb70.firebaseapp.com",
    projectId: "job-1234-dcb70",
    storageBucket: "job-1234-dcb70.firebasestorage.app",
    messagingSenderId: "809139267098",
    appId: "1:809139267098:web:6dbdfdddca41499df813a3",
    measurementId: "G-XZE75Q1K91"
};

// ---- Initialize Firebase (idempotent) ----
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const auth = firebase.auth();
const db = firebase.firestore();

// ---- Expose globals for dashboard.html + script.js (LEN SOS system) ----
window.fbDb = db;
window.auth = auth;
window.currentUser = null;
window.userProfile = null;

// ---- Auto-load full user profile whenever auth state changes ----
async function loadUserProfile(uid) {
    if (!uid || !db) return;
    try {
        const doc = await db.collection('users').doc(uid).get();
        if (doc.exists) {
            window.userProfile = doc.data();
            console.log('[Auth] ✅ User profile loaded:', window.userProfile.fullName);
        } else {
            console.warn('[Auth] No profile document found for UID:', uid);
            window.userProfile = null;
        }
    } catch (err) {
        console.error('[Auth] Failed to load profile:', err);
        window.userProfile = null;
    }
}

// ---- Check auth state + redirect + profile load (works on BOTH index.html and dashboard.html) ----
// ==================== REPLACE the entire onAuthStateChanged block (req 2 + 5) ====================
auth.onAuthStateChanged(async (user) => {
    window.currentUser = user;

    const currentPath = window.location.pathname.toLowerCase();
    const isLoginPage = currentPath.includes('index.html') || 
                       currentPath.endsWith('/') || 
                       currentPath === '' || 
                       currentPath === '/';

    if (user) {
        localStorage.setItem('len_user_uid', user.uid);   // ← Session stored
        await loadUserProfile(user.uid);

        if (isLoginPage) {
            window.location.replace('dashboard.html');    // ← replace() prevents loop
        }
    } else {
        localStorage.removeItem('len_user_uid');
        window.userProfile = null;

        if (!isLoginPage) {
            window.location.replace('index.html');
        }
    }
});

// ==================== UPDATE handleLogout (clears session) ====================
function handleLogout() {
    auth.signOut().then(() => {
        localStorage.removeItem('len_user_uid');
        showToast('👋 Logged out successfully');
        window.location.replace('index.html');
    }).catch(err => {
        console.error('Logout error:', err);
        showToast('⚠️ Logout failed');
    });
}

// ---- Tab Switching ----
function switchTab(tab) {
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.auth-panel').forEach(p => p.classList.remove('active'));
    hideError();

    if (tab === 'login') {
        document.getElementById('tab-login').classList.add('active');
        document.getElementById('panel-login').classList.add('active');
    } else {
        document.getElementById('tab-signup').classList.add('active');
        document.getElementById('panel-signup').classList.add('active');
    }
}

// ---- Toggle Switches ----
function toggleSwitch(id) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active');
}

// ---- Password Strength Checker ----
function checkPasswordStrength(password) {
    const bars = [
        document.getElementById('str-1'),
        document.getElementById('str-2'),
        document.getElementById('str-3'),
        document.getElementById('str-4')
    ];
    const textEl = document.getElementById('str-text');

    bars.forEach(b => b.className = 'strength-bar');

    if (!password) {
        textEl.textContent = '';
        return;
    }

    let score = 0;
    if (password.length >= 6) score++;
    if (password.length >= 10) score++;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;

    const strength = Math.min(score, 4);
    const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
    const classes = ['', 'weak', 'weak', 'medium', 'strong'];

    for (let i = 0; i < strength; i++) {
        bars[i].className = `strength-bar ${classes[strength]}`;
    }
    textEl.textContent = labels[strength] || '';
}

// ---- Error Display ----
function showError(message) {
    const errDiv = document.getElementById('auth-error');
    const errText = document.getElementById('error-text');
    errText.textContent = message;
    errDiv.classList.add('show');

    const frame = document.querySelector('.phone-frame');
    if (frame) {
        frame.classList.add('shake');
        setTimeout(() => frame.classList.remove('shake'), 400);
    }
}

function hideError() {
    const errDiv = document.getElementById('auth-error');
    if (errDiv) errDiv.classList.remove('show');
}

// ---- Toast ----
function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}

// ---- Set Loading State ----
function setLoading(btnId, loading) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    if (loading) {
        btn.classList.add('loading');
        btn.disabled = true;
    } else {
        btn.classList.remove('loading');
        btn.disabled = false;
    }
}

// ========================================
//  LOGIN
// ========================================
async function handleLogin(event) {
    event.preventDefault();
    hideError();

    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;

    if (!email || !password) {
        showError('Please enter both email and password.');
        return;
    }

    setLoading('login-btn', true);

    try {
        await auth.signInWithEmailAndPassword(email, password);
        showToast('✅ Welcome back! Redirecting...');
        // Redirect & profile load handled by onAuthStateChanged
    } catch (error) {
        console.error('Login error:', error);
        const messages = {
            'auth/user-not-found': 'No account found with this email. Please sign up.',
            'auth/wrong-password': 'Incorrect password. Please try again.',
            'auth/invalid-email': 'Please enter a valid email address.',
            'auth/too-many-requests': 'Too many attempts. Please try again later.',
            'auth/invalid-credential': 'Invalid email or password.',
            'auth/network-request-failed': 'Network error. Please check your connection.'
        };
        showError(messages[error.code] || error.message);
        setLoading('login-btn', false);
    }
}

// ========================================
//  SIGNUP
// ========================================
async function handleSignup(event) {
    event.preventDefault();
    hideError();

    // === INPUTS ===
    const firstName = sanitizeInput(document.getElementById('signup-fname').value);
    const lastName  = sanitizeInput(document.getElementById('signup-lname').value);
    const email     = sanitizeInput(document.getElementById('signup-email').value);
    const phone     = document.getElementById('signup-phone').value.trim();
    const city      = sanitizeInput(document.getElementById('signup-city').value);
    const age       = document.getElementById('signup-age').value;
    const gender    = document.getElementById('signup-gender').value;
    const bloodType = document.getElementById('signup-blood').value;
    const height    = document.getElementById('signup-height').value;
    const allergies = sanitizeInput(document.getElementById('signup-allergies').value);
    const medications = sanitizeInput(document.getElementById('signup-medications').value);
    const conditions = sanitizeInput(document.getElementById('signup-conditions').value);
    const ecName    = sanitizeInput(document.getElementById('signup-ec-name').value);
    const ecPhone   = document.getElementById('signup-ec-phone').value.trim();
    const ecRelation = document.getElementById('signup-ec-relation').value;
    const password  = document.getElementById('signup-password').value;
    const confirmPassword = document.getElementById('signup-confirm').value;

    const isBloodDonor = document.getElementById('toggle-donor').classList.contains('active');
    const isHelper     = document.getElementById('toggle-helper').classList.contains('active');
    const isOrganDonor = document.getElementById('toggle-organ').classList.contains('active');

    // === VALIDATION ===
    if (!firstName) return showError('First name is required.');
    if (!email) return showError('Email is required.');
    if (!phone || !/^\d{10}$/.test(phone)) return showError('Phone must be 10 digits.');
    if (!age) return showError('Age is required.');
    if (!city) return showError('City is required.');
    if (!bloodType) return showError('Blood type is required.');
    if (!ecName || !ecPhone) return showError('Emergency contact is required.');
    if (password.length < 6) return showError('Password must be at least 6 characters.');
    if (password !== confirmPassword) return showError('Passwords do not match.');

    setLoading('signup-btn', true);

    try {
        // 🔥 STEP 1: CREATE AUTH USER
        const userCredential = await auth.createUserWithEmailAndPassword(email, password);
        const user = userCredential.user;

        // 🔥 STEP 2: UPDATE DISPLAY NAME
        await user.updateProfile({
            displayName: `${firstName} ${lastName}`
        });

        // 🔥 STEP 3: SAVE FULL PROFILE
        await db.collection('users').doc(user.uid).set({
            firstName,
            lastName,
            fullName: `${firstName} ${lastName}`,
            email,
            phone,
            age: parseInt(age),
            gender,
            city,
            bloodType,
            height: height ? parseInt(height) : null,
            allergies: allergies || 'None',
            medications: medications || 'None',
            medicalConditions: conditions || 'None',

            emergencyContact: {
                name: ecName,
                phone: ecPhone,
                relationship: ecRelation || 'Other'
            },

            preferences: {
                bloodDonor: isBloodDonor,
                registeredHelper: isHelper,
                organDonor: isOrganDonor
            },

            role: isHelper ? 'helper' : 'user',

            heroPoints: 0,
            level: 1,
            rescueCount: 0,
            rating: 5.0,

            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        showToast('🎉 Account created successfully!');
        setLoading('signup-btn', false);

        // redirect handled automatically by onAuthStateChanged

    } catch (error) {
        console.error('Signup error:', error);

        const messages = {
            'auth/email-already-in-use': 'Email already exists.',
            'auth/invalid-email': 'Invalid email.',
            'auth/weak-password': 'Weak password.',
            'auth/network-request-failed': 'Network error.'
        };

        showError(messages[error.code] || error.message);
        setLoading('signup-btn', false);
    }
}

// ========================================
//  GOOGLE SIGN IN
// ========================================
let isSigningIn = false;

async function handleGoogleSignIn() {
    if (isSigningIn) return; // 🚫 prevent double popup
    isSigningIn = true;

    hideError();

    const provider = new firebase.auth.GoogleAuthProvider();
    provider.addScope('email');

    try {
        const result = await auth.signInWithPopup(provider);
        const user = result.user;
        const isNewUser = result.additionalUserInfo?.isNewUser;

        if (isNewUser) {
            await db.collection('users').doc(user.uid).set({
                fullName: user.displayName || '',
                email: user.email,
                photoURL: user.photoURL || '',
                role: 'user',
                signInMethod: 'google',
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });

            showToast('🎉 Welcome! Complete your profile.');
        } else {
            showToast('✅ Welcome back!');
        }

    } catch (error) {
        console.error('Google sign-in error:', error);

        if (error.code === 'auth/popup-closed-by-user') {
            // silent ignore
        } else if (error.code === 'auth/popup-blocked') {
            showError('⚠️ Allow popups for this site');
        } else if (error.code === 'auth/network-request-failed') {
            showError('🌐 Network error');
        } else {
            showError(error.message);
        }

    } finally {
        isSigningIn = false;
    }
}


// ========================================
//  FORGOT PASSWORD
// ========================================
async function handleForgotPassword() {
    const email = document.getElementById('login-email').value.trim();

    if (!email) {
        showError('Please enter your email first.');
        document.getElementById('login-email').focus();
        return;
    }

    try {
        await auth.sendPasswordResetEmail(email);
        showToast(`📧 Password reset link sent to ${email}`);
    } catch (error) {
        console.error('Reset error:', error);
        const messages = {
            'auth/user-not-found': 'No account found with this email.',
            'auth/invalid-email': 'Invalid email address.'
        };
        showError(messages[error.code] || error.message);
    }
}

// ---- Status Clock ----
function updateClock() {
    const el = document.getElementById('clock');
    if (!el) return;
    const now = new Date();
    let h = now.getHours() % 12 || 12;
    const m = now.getMinutes().toString().padStart(2, '0');
    el.textContent = `${h}:${m}`;
}
updateClock();
setInterval(updateClock, 30000);

// ---- Initialize (ready for both pages) ----
console.log('[Auth System] ✅ Fully initialized with global window.fbDb, window.currentUser & window.userProfile support');
function sanitizeInput(str) {
    return str.replace(/[<>]/g, '').trim();
}