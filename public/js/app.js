const { createApp } = Vue;

const SUCCESS_RESET_SECONDS = 10;
const IDLE_RESET_MS = 90 * 1000; // return to the start screen if a kiosk is abandoned mid-flow

const app = createApp({
  data() {
    return {
      currentStep: 'search', // search, pin, confirm, success
      searchQuery: '',
      searchResults: [],
      searching: false,
      selectedVolunteer: null,
      pinEntry: '',
      pinError: '',
      pinLocked: false,
      checkinToken: null,
      availableEvents: [],
      selectedEvent: null,
      checkinError: '',
      currentTime: '',
      resetCountdown: 0,
      apiBaseUrl: 'api', // relative, so it works behind a proxy sub-path
    };
  },
  methods: {
    // Debounced so we don't hit the server on every keystroke
    onSearchInput() {
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => this.searchVolunteers(), 250);
    },

    async searchVolunteers() {
      const query = this.searchQuery.trim();
      const requestId = ++this._searchSeq;

      if (query.length < 2) {
        this.searchResults = [];
        this.searching = false;
        return;
      }

      this.searching = true;
      try {
        const response = await fetch(
          `${this.apiBaseUrl}/volunteers/search?q=${encodeURIComponent(query)}`
        );
        const results = await response.json();
        // Ignore responses that arrive after a newer search was started
        if (requestId !== this._searchSeq) return;
        this.searchResults = response.ok ? results : [];
      } catch (error) {
        console.error('Search error:', error);
        if (requestId === this._searchSeq) this.searchResults = [];
      } finally {
        if (requestId === this._searchSeq) this.searching = false;
      }
    },

    selectVolunteer(volunteer) {
      this.selectedVolunteer = volunteer;
      this.pinEntry = '';
      this.pinError = '';
      this.pinLocked = false;
      this.checkinToken = null;
      this.currentStep = 'pin';
      this.focusRef('pinInput');
    },

    async verifyPin() {
      if (!/^\d{4}$/.test(this.pinEntry)) {
        this.pinError = 'PIN must be 4 digits';
        return;
      }

      try {
        const response = await fetch(
          `${this.apiBaseUrl}/volunteers/${this.selectedVolunteer.id}/verify-pin`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pin: this.pinEntry }),
          }
        );

        const data = await response.json();

        if (!response.ok) {
          this.pinError = data.error || 'Invalid PIN';
          this.pinLocked = !!data.lockout;
          this.pinEntry = '';
          if (!this.pinLocked) this.focusRef('pinInput');
          return;
        }

        this.checkinToken = data.token;
        this.checkinError = '';
        this.selectedEvent = null;
        await this.fetchTodaysEvents();
        this.currentStep = 'confirm';
      } catch (error) {
        console.error('PIN verification error:', error);
        this.pinError = 'Could not reach the server. Please try again.';
      }
    },

    async fetchTodaysEvents() {
      try {
        const response = await fetch(`${this.apiBaseUrl}/events/today`);
        this.availableEvents = response.ok ? await response.json() : [];

        if (this.availableEvents.length === 1) {
          this.selectedEvent = this.availableEvents[0];
        }
      } catch (error) {
        console.error('Error fetching events:', error);
        this.availableEvents = [];
      }
    },

    selectEvent(event) {
      this.selectedEvent = event;
      this.checkinError = '';
    },

    async completeCheckin() {
      this.checkinError = '';
      try {
        const response = await fetch(`${this.apiBaseUrl}/checkins`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: this.checkinToken,
            eventId: this.selectedEvent.id,
          }),
        });

        const data = await response.json();

        if (!response.ok) {
          if (data.expired) {
            this.checkinToken = null;
            this.pinEntry = '';
            this.pinError = data.error;
            this.currentStep = 'pin';
            this.focusRef('pinInput');
            return;
          }
          this.checkinError = data.error || 'Check-in failed';
          return;
        }

        this.checkinToken = null;
        this.updateCurrentTime();
        this.currentStep = 'success';
        this.startSuccessCountdown();
      } catch (error) {
        console.error('Check-in error:', error);
        this.checkinError = 'Could not reach the server. Please try again.';
      }
    },

    backToPin() {
      this.pinEntry = '';
      this.pinError = '';
      this.currentStep = 'pin';
      this.focusRef('pinInput');
    },

    startSuccessCountdown() {
      clearInterval(this._countdownTimer);
      this.resetCountdown = SUCCESS_RESET_SECONDS;
      this._countdownTimer = setInterval(() => {
        this.resetCountdown--;
        if (this.resetCountdown <= 0) this.startNew();
      }, 1000);
    },

    startNew() {
      clearInterval(this._countdownTimer);
      clearTimeout(this._searchTimer);
      this._searchSeq++;
      this.currentStep = 'search';
      this.searchQuery = '';
      this.searchResults = [];
      this.searching = false;
      this.selectedVolunteer = null;
      this.selectedEvent = null;
      this.availableEvents = [];
      this.checkinToken = null;
      this.checkinError = '';
      this.pinEntry = '';
      this.pinError = '';
      this.pinLocked = false;
      this.resetCountdown = 0;
      this.focusRef('searchInput');
    },

    resetSearch() {
      this.startNew();
    },

    focusRef(name) {
      this.$nextTick(() => {
        const el = this.$refs[name];
        if (el) el.focus();
      });
    },

    // event_date is 'YYYY-MM-DD'; build it as a local date so it doesn't shift a day in US time zones
    formatDate(dateStr) {
      const [y, m, d] = String(dateStr).split('-').map(Number);
      const date = new Date(y, m - 1, d);
      return date.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    },

    updateCurrentTime() {
      this.currentTime = new Date().toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
      });
    },

    // Any tap/keypress restarts the idle timer; if nobody touches the kiosk for a while, start over
    resetIdleTimer() {
      clearTimeout(this._idleTimer);
      this._idleTimer = setTimeout(() => {
        if (this.currentStep !== 'search' || this.searchQuery) this.startNew();
      }, IDLE_RESET_MS);
    },
  },

  created() {
    this._searchTimer = null;
    this._searchSeq = 0;
    this._countdownTimer = null;
    this._idleTimer = null;
  },

  mounted() {
    document.getElementById('app').style.display = 'block';
    this._onActivity = () => this.resetIdleTimer();
    ['pointerdown', 'keydown'].forEach((evt) =>
      document.addEventListener(evt, this._onActivity)
    );
    this.resetIdleTimer();
    this.focusRef('searchInput');
  },

  unmounted() {
    ['pointerdown', 'keydown'].forEach((evt) =>
      document.removeEventListener(evt, this._onActivity)
    );
    clearTimeout(this._idleTimer);
    clearInterval(this._countdownTimer);
    clearTimeout(this._searchTimer);
  },
});

app.mount('#app');
