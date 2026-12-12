(() => {
  'use strict';

  // DOM elements
  const overlay = document.getElementById('overlay');
  const startBtn = document.getElementById('startBtn');
  const shopBtn = document.getElementById('shopBtn');
  const openShopLink = document.getElementById('openShopLink');
  const shopOverlay = document.getElementById('shopOverlay');
  const shopCloseBtn = document.getElementById('shopCloseBtn');
  const shopItemList = document.getElementById('shopItemList');
  const shopCoinDisplay = document.getElementById('shopCoinDisplay');
  const shopMsg = document.getElementById('shopMsg');
  const rulesBlock = document.getElementById('rulesBlock');
  const finalStats = document.getElementById('finalStats');
  const authTabs = document.getElementById('authTabs');
  const authHint = document.getElementById('authHint');
  const authSwitch = document.getElementById('authSwitch');
  const userRow = document.getElementById('userRow');
  const usernameInput = document.getElementById('usernameInput');
  const phoneInput = document.getElementById('phoneInput');
  const emailInput = document.getElementById('emailInput');
  const usernameSave = document.getElementById('usernameSave');
  const logoutBtn = document.getElementById('logoutBtn');
  const phoneConsentRow = document.getElementById('phoneConsentRow');
  const phoneConsent = document.getElementById('phoneConsent');
  const userMsg = document.getElementById('userMsg');
  const otpRow = document.getElementById('otpRow');
  const otpInput = document.getElementById('otpInput');
  const otpVerify = document.getElementById('otpVerify');
  const resendOtpBtn = document.getElementById('resendOtpBtn');
  const cancelOtpBtn = document.getElementById('cancelOtpBtn');
  const authLabel = document.getElementById('authLabel');
  const phonePrompt = document.getElementById('phonePrompt');
  const phonePromptEntry = document.getElementById('phonePromptEntry');
  const phonePromptCode = document.getElementById('phonePromptCode');
  const phonePromptMsg = document.getElementById('phonePromptMsg');
  const addPhoneInput = document.getElementById('addPhoneInput');
  const addPhoneSend = document.getElementById('addPhoneSend');
  const addPhoneConsentRow = document.getElementById('addPhoneConsentRow');
  const addPhoneConsent = document.getElementById('addPhoneConsent');
  const addPhoneCode = document.getElementById('addPhoneCode');
  const addPhoneVerify = document.getElementById('addPhoneVerify');
  const phonePromptLater = document.getElementById('phonePromptLater');
  const addPhoneBack = document.getElementById('addPhoneBack');

  // Email is the default (and the only way to create an account). Phone login
  // is for players who linked a number after a round; remember it only once
  // they have actually logged in that way.
  const LOGIN_METHOD_KEY = 'rg_login_method';
  let currentAuthTab = localStorage.getItem(LOGIN_METHOD_KEY) === 'phone' ? 'phone' : 'email';
  let resendTimer = null;
  let resendSeconds = 0;

  function setUserMsg(text, ok) {
    userMsg.textContent = text;
    userMsg.classList.toggle('ok', !!ok);
  }

  function setShopMsg(text, ok) {
    if (!shopMsg) return;
    shopMsg.textContent = text;
    shopMsg.classList.toggle('ok', !!ok);
  }

  function updateCoinDisplays() {
    if (shopCoinDisplay && window.RG_API) {
      shopCoinDisplay.textContent = window.RG_API.coins;
    }
  }

  // Show or hide the logged-out chrome (hint line + email/phone switch).
  function setLoginChrome(visible) {
    authTabs.classList.toggle('hidden', !visible);
    authSwitch.classList.toggle('hidden', !visible);
  }

  function switchAuthTab(tab) {
    currentAuthTab = tab === 'phone' ? 'phone' : 'email';
    if (currentAuthTab === 'phone') {
      phoneInput.classList.remove('hidden');
      emailInput.classList.add('hidden');
      phoneConsentRow.classList.remove('hidden');
      authHint.textContent = 'Log in with the phone on your account';
      authSwitch.textContent = 'New here? Sign up with email';
    } else {
      emailInput.classList.remove('hidden');
      phoneInput.classList.add('hidden');
      phoneConsentRow.classList.add('hidden');
      authHint.textContent = 'New players sign up with email';
      authSwitch.textContent = 'Have a phone login? Log in by text';
    }
    setUserMsg('', false);
  }

  async function setAuthState(session) {
    const api = window.RG_API;
    clearInterval(resendTimer);
    otpRow.classList.add('hidden');

    if (session && session.user && api) {
      if (!api.username) {
        await api.ensurePlayerRow();
        await api.loadPlayerData();
      }
      setLoginChrome(false);
      phoneConsentRow.classList.add('hidden');
      phoneInput.classList.add('hidden');
      emailInput.classList.add('hidden');
      usernameInput.classList.remove('hidden');
      usernameInput.type = 'text';
      usernameInput.value = api.username || session.user.email || 'Player';
      usernameInput.placeholder = 'Your username';
      usernameSave.textContent = 'SAVE';
      authLabel.classList.remove('hidden');
      authLabel.textContent = 'Playing as';
      logoutBtn.classList.remove('hidden');
      userRow.classList.remove('hidden');
    } else {
      setLoginChrome(true);
      resetPhonePrompt();
      usernameInput.classList.add('hidden');
      authLabel.classList.add('hidden');
      logoutBtn.classList.add('hidden');
      usernameSave.textContent = 'LOGIN';
      userRow.classList.remove('hidden');
      switchAuthTab(currentAuthTab);
    }
    updateCoinDisplays();
  }

  function startResendCountdown() {
    clearInterval(resendTimer);
    resendSeconds = 45;
    resendOtpBtn.disabled = true;
    resendOtpBtn.textContent = `RESEND (${resendSeconds}s)`;

    resendTimer = setInterval(() => {
      resendSeconds--;
      if (resendSeconds <= 0) {
        clearInterval(resendTimer);
        resendOtpBtn.disabled = false;
        resendOtpBtn.textContent = 'RESEND';
      } else {
        resendOtpBtn.textContent = `RESEND (${resendSeconds}s)`;
      }
    }, 1000);
  }

  async function saveUsername() {
    const api = window.RG_API;
    if (!api || !api.user) return;
    const name = usernameInput.value.trim();
    if (name === api.username) return;
    if (!/^(?!.* {2})[A-Za-z0-9_ ]{3,20}$/.test(name)) {
      setUserMsg('3-20 letters, numbers, single spaces or _', false);
      return;
    }
    usernameSave.disabled = true;
    try {
      await api.saveUsername(name);
      setUserMsg('Saved!', true);
    } catch (err) {
      setUserMsg(err.code === '23505' ? 'That name is taken — try another.' : 'Could not save name.', false);
    } finally {
      usernameSave.disabled = false;
    }
  }

  async function handleLogin() {
    const api = window.RG_API;
    if (!api) return;

    if (currentAuthTab === 'phone') {
      const rawPhone = phoneInput.value.trim();
      const digits = rawPhone.replace(/\D/g, '');
      if (digits.length < 10) {
        setUserMsg('Enter a valid 10-digit mobile number', false);
        return;
      }
      if (!phoneConsent.checked) {
        setUserMsg('Please agree to SMS terms to continue', false);
        return;
      }
      usernameSave.disabled = true;
      setUserMsg('Sending verification code...', true);
      try {
        const { error } = await api.signInWithPhone(rawPhone);
        if (error) {
          setUserMsg(phoneLoginError(error), false);
          return;
        }
        userRow.classList.add('hidden');
        setLoginChrome(false);
        phoneConsentRow.classList.add('hidden');
        otpRow.classList.remove('hidden');
        otpInput.value = '';
        otpInput.focus();
        startResendCountdown();
        setUserMsg('Verification code sent via SMS!', true);
      } catch (err) {
        setUserMsg(err.message, false);
      } finally {
        usernameSave.disabled = false;
      }
    } else {
      const email = emailInput.value.trim();
      if (!email.includes('@')) {
        setUserMsg('Enter a valid email', false);
        return;
      }
      usernameSave.disabled = true;
      setUserMsg('Sending login link/code...', true);
      try {
        const { error } = await api.signInWithOtp(email);
        if (error) {
          setUserMsg(error.message, false);
          return;
        }
        userRow.classList.add('hidden');
        setLoginChrome(false);
        otpRow.classList.remove('hidden');
        otpInput.value = '';
        otpInput.focus();
        startResendCountdown();
        setUserMsg('Check your email for your login code or link!', true);
      } catch (err) {
        setUserMsg(err.message, false);
      } finally {
        usernameSave.disabled = false;
      }
    }
  }

  async function handleVerify() {
    const api = window.RG_API;
    if (!api || otpVerify.disabled) return;
    const token = otpInput.value.trim();
    if (token.length < 6) {
      setUserMsg('Enter the code we sent you', false);
      return;
    }
    otpVerify.disabled = true;
    setUserMsg('Verifying...', true);
    try {
      let res;
      if (currentAuthTab === 'phone') {
        res = await api.verifyPhoneOtp(phoneInput.value, token);
      } else {
        res = await api.verifyOtp(emailInput.value, token);
      }
      if (res.error) {
        setUserMsg(res.error.message, false);
        return;
      }
      if (api.syncUser && (res.data.session || res.data.user)) {
        await api.syncUser(res.data.session || { user: res.data.user });
      }
      clearInterval(resendTimer);
      localStorage.setItem(LOGIN_METHOD_KEY, currentAuthTab);
      await setAuthState(res.data.session || { user: res.data.user });
      setUserMsg('Logged in!', true);
    } catch (err) {
      setUserMsg(err.message, false);
    } finally {
      otpVerify.disabled = false;
    }
  }

  async function handleResend() {
    const api = window.RG_API;
    if (!api || resendSeconds > 0) return;
    resendOtpBtn.disabled = true;
    try {
      if (currentAuthTab === 'phone') {
        const { error } = await api.signInWithPhone(phoneInput.value);
        if (error) { setUserMsg(phoneLoginError(error), false); return; }
      } else {
        const { error } = await api.signInWithOtp(emailInput.value);
        if (error) { setUserMsg(error.message, false); return; }
      }
      startResendCountdown();
      setUserMsg('New verification code sent!', true);
    } catch (err) {
      setUserMsg(err.message, false);
    }
  }

  function cancelOtp() {
    clearInterval(resendTimer);
    otpRow.classList.add('hidden');
    userRow.classList.remove('hidden');
    setLoginChrome(true);
    if (currentAuthTab === 'phone') {
      phoneConsentRow.classList.remove('hidden');
    }
    setUserMsg('', false);
  }

  // Phone login never creates an account (shouldCreateUser: false), so an
  // unknown number comes back as "signups not allowed".
  function phoneLoginError(error) {
    const msg = (error && error.message) || 'Could not send code';
    if ((error && error.code === 'otp_disabled') || /signups? not allowed/i.test(msg)) {
      return 'No account has that number yet. Sign up with email, then add your phone after a round.';
    }
    return msg;
  }

  // ---- Post-round "add a phone" invite ------------------------------------
  // Shown on the game-over screen to signed-in players with no phone on their
  // account. "Not now" hides it for PHONE_PROMPT_SNOOZE_MS on this device.
  const PHONE_PROMPT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
  const snoozeKey = (uid) => `rg_phone_prompt_snooze_${uid}`;

  function shouldOfferPhone() {
    const api = window.RG_API;
    if (!api || !api.user || api.hasPhone()) return false;
    const until = Number(localStorage.getItem(snoozeKey(api.user.id))) || 0;
    return Date.now() >= until;
  }

  function setPhonePromptMsg(text, ok) {
    phonePromptMsg.textContent = text;
    phonePromptMsg.classList.toggle('ok', !!ok);
  }

  let phonePromptUid = null;

  function showPhonePrompt() {
    const api = window.RG_API;
    const uid = api && api.user ? api.user.id : null;
    if (uid !== phonePromptUid) {
      // Different player on this device: never carry over a number or consent.
      addPhoneInput.value = '';
      addPhoneConsent.checked = false;
      phonePromptUid = uid;
    }
    showPhoneEntryStep();
    setPhonePromptMsg('', false);
    phonePrompt.classList.remove('hidden');
  }

  // Back to the number step (also how a player fixes a typo or gets a new code).
  function showPhoneEntryStep() {
    phonePromptEntry.classList.remove('hidden');
    addPhoneConsentRow.classList.remove('hidden');
    phonePromptCode.classList.add('hidden');
    phonePromptLater.classList.remove('hidden');
    addPhoneCode.value = '';
    // Button disabled states are left to the send/verify handlers' finally
    // blocks, so going back mid-request cannot bypass their guards.
  }

  function hidePhonePrompt() {
    phonePrompt.classList.add('hidden');
  }

  function resetPhonePrompt() {
    hidePhonePrompt();
    addPhoneInput.value = '';
    addPhoneConsent.checked = false;
    phonePromptUid = null;
  }

  function addPhoneError(error) {
    const msg = (error && error.message) || 'Could not add that number';
    if ((error && error.code === 'phone_exists') || /already (been )?registered|already exists/i.test(msg)) {
      return 'That number is already on another account.';
    }
    return msg;
  }

  async function handleAddPhoneSend() {
    const api = window.RG_API;
    if (!api || !api.user || addPhoneSend.disabled) return;
    const digits = addPhoneInput.value.replace(/\D/g, '');
    if (digits.length < 10) {
      setPhonePromptMsg('Enter a valid 10-digit mobile number', false);
      return;
    }
    if (!addPhoneConsent.checked) {
      setPhonePromptMsg('Please agree to SMS terms to continue', false);
      return;
    }
    addPhoneSend.disabled = true;
    setPhonePromptMsg('Sending code...', true);
    try {
      const { error } = await api.addPhone(addPhoneInput.value);
      if (error) {
        setPhonePromptMsg(addPhoneError(error), false);
        return;
      }
      phonePromptEntry.classList.add('hidden');
      addPhoneConsentRow.classList.add('hidden');
      phonePromptCode.classList.remove('hidden');
      addPhoneCode.value = '';
      addPhoneCode.focus();
      setPhonePromptMsg('Code sent by text!', true);
    } catch (err) {
      setPhonePromptMsg(err.message, false);
    } finally {
      addPhoneSend.disabled = false;
    }
  }

  async function handleAddPhoneVerify() {
    const api = window.RG_API;
    if (!api || !api.user || addPhoneVerify.disabled) return;
    const token = addPhoneCode.value.trim();
    if (token.length < 6) {
      setPhonePromptMsg('Enter the 6-digit code', false);
      return;
    }
    addPhoneVerify.disabled = true;
    setPhonePromptMsg('Verifying...', true);
    try {
      const res = await api.verifyAddedPhone(addPhoneInput.value, token);
      if (res.error) {
        setPhonePromptMsg(res.error.message, false);
        return;
      }
      phonePromptCode.classList.add('hidden');
      phonePromptLater.classList.add('hidden');
      setPhonePromptMsg('Phone added! Next time, choose "Log in by text".', true);
      localStorage.setItem(LOGIN_METHOD_KEY, 'phone');
      currentAuthTab = 'phone';
    } catch (err) {
      setPhonePromptMsg(err.message, false);
    } finally {
      addPhoneVerify.disabled = false;
    }
  }

  function snoozePhonePrompt() {
    const api = window.RG_API;
    if (api && api.user) {
      localStorage.setItem(snoozeKey(api.user.id), String(Date.now() + PHONE_PROMPT_SNOOZE_MS));
    }
    hidePhonePrompt();
  }

  async function handleLogout() {
    const api = window.RG_API;
    if (!api) return;
    logoutBtn.disabled = true;
    try {
      await api.signOut();
      setAuthState(null);
      setUserMsg('Logged out', true);
    } catch (err) {
      setUserMsg(err.message, false);
    } finally {
      logoutBtn.disabled = false;
    }
  }

  // Shop rows come from the database; escape text and coerce numbers before
  // building HTML (defense in depth: the catalog is currently admin-written).
  function esc(s){ return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  function renderShop() {
    const api = window.RG_API;
    if (!shopItemList || !api) return;
    updateCoinDisplays();
    if (!api.shopCatalog.length) {
      shopItemList.innerHTML = '<div style="text-align:center; opacity:0.6; padding:20px; font-family:ui-monospace,monospace;">No shop items available. Check connection and retry.</div>';
      return;
    }

    const icons = {
      'ROD': '🦯',
      'LINE': '🧵',
      'BAIT': '🪱',
      'REEL': '⚙️',
      'SKIN': '✨'
    };

    shopItemList.innerHTML = api.shopCatalog.map(item => {
      const owned = api.hasUpgrade(item.asset_key);
      const canAfford = api.user && api.coins >= item.cost;
      const icon = icons[item.item_type] || '🎒';

      let btnHtml;
      if (owned) {
        btnHtml = '<button class="shop-buy-btn owned-badge" disabled>OWNED ✓</button>';
      } else if (!api.user) {
        btnHtml = '<button class="shop-buy-btn" disabled title="Login to purchase">LOGIN</button>';
      } else if (canAfford) {
        btnHtml = `<button class="shop-buy-btn" data-id="${num(item.id)}">BUY</button>`;
      } else {
        btnHtml = `<button class="shop-buy-btn" disabled>NEED 🪙</button>`;
      }

      return `
        <div class="shop-card ${owned ? 'owned' : ''}">
          <div class="shop-info">
            <div class="shop-info-top">
              <span class="shop-item-name">${icon} ${esc(item.name)}</span>
              <span class="shop-type-badge">${esc(item.item_type)}</span>
            </div>
            <div class="shop-desc">${esc(item.description || '')}</div>
          </div>
          <div class="shop-action">
            <div class="shop-cost">${num(item.cost)} 🪙</div>
            ${btnHtml}
          </div>
        </div>
      `;
    }).join('');

    shopItemList.querySelectorAll('button[data-id]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const itemId = parseInt(btn.getAttribute('data-id'), 10);
        const item = api.shopCatalog.find(i => i.id === itemId);
        if (!item) return;
        btn.disabled = true;
        btn.textContent = '...';
        try {
          await api.purchaseItem(itemId);
          api.coins -= item.cost;
          api.inventory.add(item.asset_key);
          setShopMsg(`Equipped ${item.name}!`, true);
          if (window.RG_GAME) window.RG_GAME.toast('UNLOCKED ' + item.name.toUpperCase());
          renderShop();
        } catch (err) {
          console.error('Purchase failed', err);
          setShopMsg(err.message || 'Purchase failed', false);
          btn.disabled = false;
          btn.textContent = 'BUY';
        }
      });
    });
  }

  async function openShop() {
    setShopMsg('', false);
    shopOverlay.classList.remove('hidden');
    if (window.RG_API) {
      await window.RG_API.loadShopCatalog();
      await window.RG_API.loadPlayerData();
    }
    renderShop();
  }

  function closeShop() {
    shopOverlay.classList.add('hidden');
  }

  // Hook game events
  let roundSeq = 0; // guards against a slow submission repainting a newer round
  function hookGame() {
    if (window.RG_GAME) {
      window.RG_GAME.onGameOver = (summary, earnedCoins, submission) => {
        rulesBlock.classList.add('hidden');
        finalStats.classList.remove('hidden');
        const api = window.RG_API;
        const loggedIn = !!(api && api.user);
        const coinsBefore = loggedIn ? api.coins : 0;
        const seq = ++roundSeq;

        const render = (coinLine) => {
          finalStats.innerHTML =
            `FINAL SCORE <em>${num(summary.score)}</em>${coinLine}<br>` +
            `LONGEST DRIVE <em>${Math.round(num(summary.bestDist))} yd</em><br>` +
            `FISH LANDED <em>${num(summary.fishCaught)}</em>`;
        };
        const showError = (text) => {
          const note = document.createElement('div');
          note.className = 'round-error';
          note.textContent = text;
          finalStats.appendChild(note);
        };

        if (!loggedIn) {
          render(` &middot; +${num(earnedCoins)} 🪙`);
        } else {
          // Coins are credited by the server only; do not show them until the
          // round is accepted, and take the balance from the server.
          render(' &middot; saving&hellip;');
          Promise.resolve(submission).then(async (res) => {
            if (res && res.ok) {
              const coinsAfter = await api.refreshCoins();
              if (seq !== roundSeq) { updateCoinDisplays(); return; }
              const gained = coinsAfter === null ? earnedCoins : Math.max(0, coinsAfter - coinsBefore);
              render(` &middot; +${num(gained)} 🪙`);
            } else if (seq === roundSeq) {
              render(' &middot; not saved');
              showError(`Round not saved: ${(res && res.error) || 'unknown error'}`);
            }
            updateCoinDisplays();
          }).catch((e) => {
            console.warn('round result render failed', e);
            if (seq === roundSeq) render(' &middot; result unknown');
          });
        }
        if (shouldOfferPhone()) showPhonePrompt();
        else hidePhonePrompt();
        startBtn.textContent = 'PLAY AGAIN';
        overlay.classList.remove('hidden');
      };
    } else {
      setTimeout(hookGame, 50);
    }
  }
  hookGame();

  startBtn.addEventListener('click', () => {
    overlay.classList.add('hidden');
    if (window.RG_GAME) window.RG_GAME.newRound();
  });

  if (shopBtn) shopBtn.addEventListener('click', openShop);
  if (openShopLink) openShopLink.addEventListener('click', openShop);
  if (shopCloseBtn) shopCloseBtn.addEventListener('click', closeShop);

  authSwitch.addEventListener('click', () => {
    switchAuthTab(currentAuthTab === 'phone' ? 'email' : 'phone');
  });

  // US-style formatting as you type; numbers starting with + are left alone.
  function formatPhoneInput(el) {
    const val = el.value;
    if (val.startsWith('+')) return;
    let digits = val.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('1')) {
      digits = digits.slice(1);
    }
    digits = digits.slice(0, 10);
    if (digits.length === 0) {
      el.value = '';
    } else if (digits.length <= 3) {
      el.value = `(${digits}`;
    } else if (digits.length <= 6) {
      el.value = `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    } else {
      el.value = `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    }
  }
  phoneInput.addEventListener('input', () => formatPhoneInput(phoneInput));
  addPhoneInput.addEventListener('input', () => formatPhoneInput(addPhoneInput));

  // SMS codes are 6 digits; email codes may be 6-8 depending on the Supabase
  // mailer setting, so email auto-submits only at the maximum length.
  otpInput.addEventListener('input', () => {
    const digits = otpInput.value.replace(/\D/g, '').slice(0, 8);
    otpInput.value = digits;
    if ((currentAuthTab === 'phone' && digits.length === 6) || digits.length === 8) {
      handleVerify();
    }
  });

  addPhoneCode.addEventListener('input', () => {
    const digits = addPhoneCode.value.replace(/\D/g, '').slice(0, 6);
    addPhoneCode.value = digits;
    if (digits.length === 6) handleAddPhoneVerify();
  });
  addPhoneInput.addEventListener('keydown', e => { if (e.key === 'Enter') handleAddPhoneSend(); });
  addPhoneCode.addEventListener('keydown', e => { if (e.key === 'Enter') handleAddPhoneVerify(); });
  addPhoneSend.addEventListener('click', handleAddPhoneSend);
  addPhoneVerify.addEventListener('click', handleAddPhoneVerify);
  phonePromptLater.addEventListener('click', snoozePhonePrompt);
  addPhoneBack.addEventListener('click', () => {
    showPhoneEntryStep();
    setPhonePromptMsg('', false);
    addPhoneInput.focus();
  });

  usernameSave.addEventListener('click', () => {
    if (usernameSave.textContent === 'LOGIN') handleLogin();
    else saveUsername();
  });

  [usernameInput, phoneInput, emailInput].forEach(inp => {
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        if (usernameSave.textContent === 'LOGIN') handleLogin();
        else saveUsername();
      }
    });
  });

  otpInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') handleVerify();
  });

  resendOtpBtn.addEventListener('click', handleResend);
  cancelOtpBtn.addEventListener('click', cancelOtp);
  logoutBtn.addEventListener('click', handleLogout);
  otpVerify.addEventListener('click', handleVerify);

  // Initial tab setup
  switchAuthTab(currentAuthTab);

  // Initialize API auth & catalog
  if (window.RG_API) {
    window.RG_API.loadShopCatalog();
    window.RG_API.initAuth(setAuthState);
  }
})();
