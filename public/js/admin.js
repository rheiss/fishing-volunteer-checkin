const { createApp } = Vue;

const TOKEN_KEY = 'adminToken';

function localDateString(d) {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function emptyManualCheckin() {
  return { volunteerId: '', volunteerSearch: '', eventId: '', notes: '' };
}

const adminApp = createApp({
  data() {
    const now = new Date();
    return {
      token: sessionStorage.getItem(TOKEN_KEY) || '',
      user: null,
      login: { username: '', password: '' },
      loginError: '',
      showPw: { login: false, current: false, next: false, confirm: false },

      currentTab: 'export',
      tabs: [
        { id: 'export', label: '📊 Export Check-ins' },
        { id: 'import', label: '📥 Import Volunteers' },
        { id: 'volunteers', label: '👤 Add Volunteer / Reset PIN' },
        { id: 'events', label: '🎣 Add Event' },
        { id: 'importEvents', label: '📅 Import Events' },
        { id: 'manual', label: '✏️ Manual Check-in' },
        { id: 'staff', label: '👥 Staff & Passwords' },
      ],
      exportFilter: {
        startDate: localDateString(new Date(now.getFullYear(), 0, 1)),
        endDate: localDateString(now),
      },
      importData: '',
      importResult: null,
      importEventsData: '',
      importEventsResult: null,
      newEvent: { name: '', eventDate: '', description: '', season: '' },
      newVolunteer: { name: '', phone: '', pin: '' },
      volunteerMessage: '',
      pinReset: { search: '', results: [], selected: null, pin: '' },
      manualCheckin: emptyManualCheckin(),
      volunteerSearchResults: [],
      staff: [],
      staffMessage: '',
      staffError: '',
      newStaff: { username: '', email: '', password: '' },
      editFor: null,
      editStaff: { username: '', email: '' },
      resetFor: null,
      resetPassword: '',
      pwChange: { current: '', next: '', confirm: '' },
      allEvents: [],
      apiBaseUrl: 'api', // relative, so it works behind a proxy sub-path
    };
  },
  methods: {
    // fetch wrapper that adds the login token and logs out on 401
    async api(path, options = {}) {
      const headers = { ...(options.headers || {}), Authorization: `Bearer ${this.token}` };
      const response = await fetch(`${this.apiBaseUrl}${path}`, { ...options, headers });
      if (response.status === 401) {
        this.clearSession();
        throw new Error('Session expired. Please log in again.');
      }
      return response;
    },

    async readJson(response) {
      try {
        return await response.json();
      } catch {
        return {};
      }
    },

    async doLogin() {
      this.loginError = '';
      try {
        const response = await fetch(`${this.apiBaseUrl}/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.login),
        });
        const data = await this.readJson(response);
        if (!response.ok) {
          this.loginError = data.error || 'Login failed';
          return;
        }
        this.token = data.token;
        this.user = data.user;
        sessionStorage.setItem(TOKEN_KEY, data.token);
        this.login = { username: '', password: '' };
        this.showPw.login = false;
        this.loadEvents();
      } catch (error) {
        console.error('Login error:', error);
        this.loginError = 'Could not reach the server';
      }
    },

    async logout() {
      try {
        await this.api('/admin/logout', { method: 'POST' });
      } catch {
        // ignore
      }
      this.clearSession();
    },

    clearSession() {
      this.token = '';
      this.user = null;
      sessionStorage.removeItem(TOKEN_KEY);
    },

    async checkSession() {
      if (!this.token) return;
      try {
        const response = await this.api('/admin/me');
        if (response.ok) {
          this.user = await response.json();
          this.loadEvents();
        }
      } catch {
        // api() already cleared the session
      }
    },

    async exportCSV() {
      try {
        const params = new URLSearchParams({
          startDate: this.exportFilter.startDate,
          endDate: this.exportFilter.endDate,
        });
        const response = await this.api(`/export/checkins?${params}`);
        if (!response.ok) {
          alert('Export failed');
          return;
        }

        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `checkins-${this.exportFilter.startDate}-to-${this.exportFilter.endDate}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
      } catch (error) {
        console.error('Export error:', error);
        alert(error.message || 'Export failed');
      }
    },

    async importVolunteers() {
      if (!this.importData.trim()) {
        alert('Please paste CSV data');
        return;
      }

      try {
        const response = await this.api('/import/volunteers', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: this.importData,
        });
        const data = await this.readJson(response);

        if (response.ok) {
          this.importResult = data;
          this.importData = '';
        } else {
          alert(data.error || 'Import failed');
        }
      } catch (error) {
        console.error('Import error:', error);
        alert(error.message || 'Import failed');
      }
    },

    async importEvents() {
      if (!this.importEventsData.trim()) {
        alert('Please paste CSV data');
        return;
      }

      try {
        const response = await this.api('/import/events', {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: this.importEventsData,
        });
        const data = await this.readJson(response);

        if (response.ok) {
          this.importEventsResult = data;
          this.importEventsData = '';
          this.loadEvents();
        } else {
          alert(data.error || 'Import failed');
        }
      } catch (error) {
        console.error('Event import error:', error);
        alert(error.message || 'Import failed');
      }
    },

    // Load a .csv file chosen from disk into a textarea
    loadCsvFile(event, field) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        this[field] = String(reader.result || '');
      };
      reader.readAsText(file);
      event.target.value = '';
    },

    async addVolunteer() {
      this.volunteerMessage = '';
      if (!this.newVolunteer.name.trim()) {
        alert('Please enter a name');
        return;
      }
      try {
        const response = await this.api('/admin/volunteers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.newVolunteer),
        });
        const data = await this.readJson(response);
        if (!response.ok) {
          alert(data.error || 'Failed to add volunteer');
          return;
        }
        this.volunteerMessage = `✓ Added ${data.volunteer.name}. Their PIN is ${data.pin}.`;
        this.newVolunteer = { name: '', phone: '', pin: '' };
      } catch (error) {
        console.error('Add volunteer error:', error);
        alert(error.message || 'Failed to add volunteer');
      }
    },

    async searchForPinReset() {
      const q = this.pinReset.search.trim();
      this.pinReset.selected = null;
      this.pinReset.results = q ? await this.adminSearch(q) : [];
    },

    selectForPinReset(vol) {
      this.pinReset.selected = vol;
      this.pinReset.search = vol.name;
      this.pinReset.results = [];
    },

    async resetPin() {
      const vol = this.pinReset.selected;
      if (!vol) return;
      try {
        const response = await this.api(`/admin/volunteers/${vol.id}/reset-pin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: this.pinReset.pin }),
        });
        const data = await this.readJson(response);
        if (!response.ok) {
          alert(data.error || 'Failed to reset PIN');
          return;
        }
        this.volunteerMessage = `✓ ${vol.name}'s PIN is now ${data.pin} (lockout cleared).`;
        this.pinReset = { search: '', results: [], selected: null, pin: '' };
      } catch (error) {
        console.error('Reset PIN error:', error);
        alert(error.message || 'Failed to reset PIN');
      }
    },

    async addEvent() {
      if (!this.newEvent.name || !this.newEvent.eventDate) {
        alert('Please fill in event name and date');
        return;
      }

      try {
        const response = await this.api('/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.newEvent),
        });
        const data = await this.readJson(response);

        if (response.ok) {
          alert('Event created!');
          this.newEvent = { name: '', eventDate: '', description: '', season: '' };
          this.loadEvents();
        } else {
          alert(data.error || 'Failed to create event');
        }
      } catch (error) {
        console.error('Event creation error:', error);
        alert(error.message || 'Failed to create event');
      }
    },

    async adminSearch(query) {
      try {
        const response = await this.api(
          `/admin/volunteers/search?q=${encodeURIComponent(query)}`
        );
        return response.ok ? await response.json() : [];
      } catch (error) {
        console.error('Search error:', error);
        return [];
      }
    },

    onManualSearchInput() {
      this.manualCheckin.volunteerId = '';
      clearTimeout(this._manualSearchTimer);
      this._manualSearchTimer = setTimeout(() => this.searchVolunteersAdmin(), 250);
    },

    async searchVolunteersAdmin() {
      const query = this.manualCheckin.volunteerSearch.trim();
      const seq = ++this._manualSearchSeq;
      const results = query ? await this.adminSearch(query) : [];
      if (seq === this._manualSearchSeq) this.volunteerSearchResults = results;
    },

    selectManualVolunteer(vol) {
      this.manualCheckin.volunteerId = vol.id;
      this.manualCheckin.volunteerSearch = vol.name;
      this.volunteerSearchResults = [];
    },

    async manualCheckIn() {
      if (!this.manualCheckin.volunteerId || !this.manualCheckin.eventId) {
        alert('Please select a volunteer and event');
        return;
      }

      try {
        const response = await this.api('/checkins/manual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            volunteerId: this.manualCheckin.volunteerId,
            eventId: this.manualCheckin.eventId,
            notes: this.manualCheckin.notes,
          }),
        });
        const data = await this.readJson(response);

        if (response.ok) {
          alert(`✓ Check-in recorded (${data.action})`);
          this.manualCheckin = emptyManualCheckin();
          this.volunteerSearchResults = [];
        } else {
          alert(data.error || 'Check-in failed');
        }
      } catch (error) {
        console.error('Check-in error:', error);
        alert(error.message || 'Check-in failed');
      }
    },

    async loadEvents() {
      try {
        const response = await this.api('/admin/events');
        if (response.ok) this.allEvents = await response.json();
      } catch (error) {
        console.error('Error loading events:', error);
      }
    },

    // ----- Staff & passwords -----
    staffNotice(message) {
      this.staffError = '';
      this.staffMessage = message;
      this.revealStaffMessage();
    },

    staffFail(message) {
      this.staffMessage = '';
      this.staffError = message;
      this.revealStaffMessage();
    },

    // The message box is at the top of the tab; make sure it's visible after an action lower down
    revealStaffMessage() {
      this.$nextTick(() => {
        const el = document.querySelector('.staff-feedback');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    },

    async loadStaff() {
      try {
        const response = await this.api('/admin/staff');
        if (response.ok) this.staff = await response.json();
      } catch (error) {
        console.error('Error loading staff:', error);
      }
    },

    async addStaff() {
      if (!this.newStaff.username.trim()) {
        this.staffFail('Please enter a username');
        return;
      }
      try {
        const response = await this.api('/admin/staff', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.newStaff),
        });
        const data = await this.readJson(response);
        if (!response.ok) {
          this.staffFail(data.error || 'Failed to add staff member');
          return;
        }
        this.staffNotice(
          data.password
            ? `✓ Added coordinator "${data.username}". Their password is: ${data.password}`
            : `✓ Added coordinator "${data.username}" with the password you entered.`
        );
        this.newStaff = { username: '', email: '', password: '' };
        this.loadStaff();
      } catch (error) {
        this.staffFail(error.message || 'Failed to add staff member');
      }
    },

    startEdit(member) {
      this.resetFor = null;
      this.editFor = member;
      this.editStaff = { username: member.username, email: member.email || '' };
    },

    async saveEdit() {
      const member = this.editFor;
      if (!member) return;
      try {
        const response = await this.api(`/admin/staff/${member.id}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(this.editStaff),
        });
        const data = await this.readJson(response);
        if (!response.ok) {
          this.staffFail(data.error || 'Failed to save');
          return;
        }
        if (member.username === this.user.username) this.user.username = data.user.username;
        this.staffNotice(`✓ Saved changes to "${data.user.username}".`);
        this.editFor = null;
        this.loadStaff();
      } catch (error) {
        this.staffFail(error.message || 'Failed to save');
      }
    },

    startReset(member) {
      this.editFor = null;
      this.resetFor = member;
      this.resetPassword = '';
    },

    async doReset() {
      const member = this.resetFor;
      if (!member) return;
      try {
        const response = await this.api(`/admin/staff/${member.id}/password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: this.resetPassword }),
        });
        const data = await this.readJson(response);
        if (!response.ok) {
          this.staffFail(data.error || 'Failed to set password');
          return;
        }
        this.staffNotice(
          data.password
            ? `✓ New password for "${member.username}": ${data.password}`
            : `✓ Password updated for "${member.username}".`
        );
        this.resetFor = null;
        this.resetPassword = '';
        this.loadStaff();
      } catch (error) {
        this.staffFail(error.message || 'Failed to set password');
      }
    },

    async toggleActive(member) {
      const activate = !member.active;
      if (!activate && !confirm(`Deactivate "${member.username}"? They will be logged out and can't log in.`)) {
        return;
      }
      try {
        const response = await this.api(`/admin/staff/${member.id}/active`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ active: activate }),
        });
        const data = await this.readJson(response);
        if (!response.ok) {
          this.staffFail(data.error || 'Failed to update');
          return;
        }
        this.staffNotice(`✓ "${member.username}" ${activate ? 'reactivated' : 'deactivated'}.`);
        this.loadStaff();
      } catch (error) {
        this.staffFail(error.message || 'Failed to update');
      }
    },

    async changeMyPassword() {
      if (this.pwChange.next !== this.pwChange.confirm) {
        this.staffFail("The new passwords don't match");
        return;
      }
      try {
        const response = await this.api('/admin/me/password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPassword: this.pwChange.current,
            newPassword: this.pwChange.next,
          }),
        });
        const data = await this.readJson(response);
        if (!response.ok) {
          this.staffFail(data.error || 'Failed to change password');
          return;
        }
        this.pwChange = { current: '', next: '', confirm: '' };
        this.showPw = { login: false, current: false, next: false, confirm: false };
        this.staffNotice('✓ Your password has been changed. Other devices you were logged in on have been logged out.');
      } catch (error) {
        this.staffFail(error.message || 'Failed to change password');
      }
    },

    isToday(dateStr) {
      return dateStr === localDateString(new Date());
    },
  },

  watch: {
    currentTab(tab) {
      if (tab === 'staff') {
        this.staffMessage = '';
        this.staffError = '';
        this.loadStaff();
      }
    },
  },

  created() {
    this._manualSearchTimer = null;
    this._manualSearchSeq = 0;
  },

  mounted() {
    this.checkSession();
  },
});

adminApp.mount('#admin-app');
