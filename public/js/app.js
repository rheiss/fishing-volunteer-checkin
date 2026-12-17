const { createApp } = Vue;

const app = createApp({
  data() {
    return {
      currentStep: 'search', // search, pin, confirm, success
      searchQuery: '',
      searchResults: [],
      selectedVolunteer: null,
      pinEntry: '',
      pinError: '',
      availableEvents: [],
      selectedEvent: null,
      currentTime: '',
      showManualEntry: false,
      manualEntry: {
        name: '',
        phone: '',
      },
      apiBaseUrl: '/api',
    };
  },
  methods: {
    async searchVolunteers() {
      if (!this.searchQuery.trim()) {
        this.searchResults = [];
        return;
      }

      try {
        const response = await fetch(
          `${this.apiBaseUrl}/volunteers/search?q=${encodeURIComponent(this.searchQuery)}`
        );
        this.searchResults = await response.json();
      } catch (error) {
        console.error('Search error:', error);
        this.searchResults = [];
      }
    },

    selectVolunteer(volunteer) {
      this.selectedVolunteer = volunteer;
      this.pinEntry = '';
      this.pinError = '';
      this.currentStep = 'pin';
    },

    toggleManualEntry() {
      this.showManualEntry = !this.showManualEntry;
      if (!this.showManualEntry) {
        this.manualEntry = { name: '', phone: '' };
      }
    },

    async manualAddVolunteer() {
      if (!this.manualEntry.name.trim()) {
        alert('Please enter a name');
        return;
      }

      const phone = this.manualEntry.phone || '';
      const pin = phone.slice(-4) || '0000';

      try {
        const response = await fetch(`${this.apiBaseUrl}/volunteers/search`);
        const volunteers = await response.json();

        const newVol = {
          id: Math.max(...volunteers.map((v) => v.id), 0) + 1,
          name: this.manualEntry.name,
          phone: phone || null,
        };

        // For demo: add to temp results
        this.searchResults = [newVol];
        this.selectVolunteer(newVol);
        this.showManualEntry = false;
        this.manualEntry = { name: '', phone: '' };
      } catch (error) {
        console.error('Error adding volunteer:', error);
      }
    },

    async verifyPin() {
      if (this.pinEntry.length !== 4) {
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
          this.pinEntry = '';
          return;
        }

        // PIN verified, fetch events
        await this.fetchTodaysEvents();
        this.currentStep = 'confirm';
      } catch (error) {
        console.error('PIN verification error:', error);
        this.pinError = 'Error verifying PIN';
      }
    },

    async fetchTodaysEvents() {
      try {
        const response = await fetch(`${this.apiBaseUrl}/events/today`);
        this.availableEvents = await response.json();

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
    },

    async completeCheckin() {
      try {
        const response = await fetch(`${this.apiBaseUrl}/checkins`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            volunteerId: this.selectedVolunteer.id,
            eventId: this.selectedEvent.id,
            checkedInByUserId: null, // Self check-in
          }),
        });

        const data = await response.json();

        if (!response.ok) {
          alert(data.error || 'Check-in failed');
          return;
        }

        this.updateCurrentTime();
        this.currentStep = 'success';
      } catch (error) {
        console.error('Check-in error:', error);
        alert('Check-in failed');
      }
    },

    startNew() {
      this.currentStep = 'search';
      this.searchQuery = '';
      this.searchResults = [];
      this.selectedVolunteer = null;
      this.selectedEvent = null;
      this.pinEntry = '';
      this.pinError = '';
      this.showManualEntry = false;
      this.manualEntry = { name: '', phone: '' };
    },

    resetSearch() {
      this.currentStep = 'search';
      this.searchQuery = '';
      this.searchResults = [];
      this.selectedVolunteer = null;
      this.pinEntry = '';
      this.pinError = '';
    },

    formatDate(dateStr) {
      const date = new Date(dateStr);
      return date.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    },

    updateCurrentTime() {
      const now = new Date();
      this.currentTime = now.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
    },

    initApp() {
      const appDiv = document.getElementById('app');
      if (appDiv) {
        appDiv.style.display = 'block';
      }
      this.updateCurrentTime();
    },
  },

  mounted() {
    this.initApp();
  },
});

app.mount('#app');
