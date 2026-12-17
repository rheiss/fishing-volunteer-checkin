const { createApp } = Vue;

const adminApp = createApp({
  data() {
    return {
      currentTab: 'export',
      tabs: [
        { id: 'export', label: '📊 Export Check-ins' },
        { id: 'import', label: '📥 Import Volunteers' },
        { id: 'events', label: '🎣 Add Event' },
        { id: 'manual', label: '✏️ Manual Check-in' },
      ],
      exportFilter: {
        startDate: new Date(new Date().getFullYear(), 0, 1).toISOString().split('T')[0],
        endDate: new Date().toISOString().split('T')[0],
      },
      importData: '',
      importMessage: '',
      newEvent: {
        name: '',
        eventDate: '',
        description: '',
        season: '',
      },
      manualCheckin: {
        volunteerId: '',
        volunteerSearch: '',
        eventId: '',
        notes: '',
      },
      volunteerSearchResults: [],
      allEvents: [],
      apiBaseUrl: '/api',
    };
  },
  methods: {
    async exportCSV() {
      try {
        const url = new URL(`${window.location.origin}${this.apiBaseUrl}/export/checkins`);
        url.searchParams.append('startDate', this.exportFilter.startDate);
        url.searchParams.append('endDate', this.exportFilter.endDate);

        const response = await fetch(url);
        if (!response.ok) {
          alert('Export failed');
          return;
        }

        const blob = await response.blob();
        const link = document.createElement('a');
        link.href = window.URL.createObjectURL(blob);
        link.download = `checkins-${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch (error) {
        console.error('Export error:', error);
        alert('Export failed');
      }
    },

    async importVolunteers() {
      if (!this.importData.trim()) {
        alert('Please paste CSV data');
        return;
      }

      try {
        const response = await fetch(`${this.apiBaseUrl}/import/volunteers`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: this.importData,
        });

        const data = await response.json();

        if (response.ok) {
          this.importMessage = `✓ Imported ${data.inserted} volunteer(s)`;
          this.importData = '';
          setTimeout(() => {
            this.importMessage = '';
          }, 3000);
        } else {
          alert(data.error || 'Import failed');
        }
      } catch (error) {
        console.error('Import error:', error);
        alert('Import failed');
      }
    },

    async addEvent() {
      if (!this.newEvent.name || !this.newEvent.eventDate) {
        alert('Please fill in event name and date');
        return;
      }

      try {
        const response = await fetch(`${this.apiBaseUrl}/events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.newEvent),
        });

        const data = await response.json();

        if (response.ok) {
          alert('Event created!');
          this.newEvent = {
            name: '',
            eventDate: '',
            description: '',
            season: '',
          };
          this.loadEvents();
        } else {
          alert(data.error || 'Failed to create event');
        }
      } catch (error) {
        console.error('Event creation error:', error);
        alert('Failed to create event');
      }
    },

    async searchVolunteersAdmin() {
      const query = this.manualCheckin.volunteerSearch;
      if (!query.trim()) {
        this.volunteerSearchResults = [];
        return;
      }

      try {
        const response = await fetch(
          `${this.apiBaseUrl}/volunteers/search?q=${encodeURIComponent(query)}`
        );
        this.volunteerSearchResults = await response.json();
      } catch (error) {
        console.error('Search error:', error);
      }
    },

    async manualCheckIn() {
      if (!this.manualCheckin.volunteerId || !this.manualCheckin.eventId) {
        alert('Please select a volunteer and event');
        return;
      }

      try {
        const response = await fetch(`${this.apiBaseUrl}/checkins/manual`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            volunteerId: this.manualCheckin.volunteerId,
            eventId: this.manualCheckin.eventId,
            checkedInByUserId: 1, // TODO: implement user auth
            notes: this.manualCheckin.notes,
          }),
        });

        const data = await response.json();

        if (response.ok) {
          alert(`✓ Check-in recorded (${data.action})`);
          this.manualCheckin = {
            volunteerId: '',
            volunteerSearch: '',
            eventId: '',
            notes: '',
          };
          this.volunteerSearchResults = [];
        } else {
          alert(data.error || 'Check-in failed');
        }
      } catch (error) {
        console.error('Check-in error:', error);
        alert('Check-in failed');
      }
    },

    async loadEvents() {
      try {
        const response = await fetch(`${this.apiBaseUrl}/events/today`);
        this.allEvents = await response.json();
      } catch (error) {
        console.error('Error loading events:', error);
      }
    },

    initApp() {
      this.loadEvents();
    },
  },

  mounted() {
    this.initApp();
  },
});

adminApp.mount('#admin-app');
