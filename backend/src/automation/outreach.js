const BrowserManager = require('./browser');
const db = require('../models/database');
const { v4: uuidv4 } = require('uuid');

class LinkedInOutreach {
  constructor() {
    this.browser = new BrowserManager();
  }

  getTodayStats() {
    const today = new Date().toISOString().split('T')[0];
    let stats = db.prepare('SELECT * FROM daily_stats WHERE date = ?').get(today);
    if (!stats) {
      db.prepare('INSERT INTO daily_stats (date) VALUES (?)').run(today);
      stats = { date: today, connections_sent: 0, messages_sent: 0, profiles_viewed: 0 };
    }
    return stats;
  }

  canSendConnection() {
    const stats = this.getTodayStats();
    return stats.connections_sent < parseInt(process.env.DAILY_CONNECTION_LIMIT || 25);
  }

  canSendMessage() {
    const stats = this.getTodayStats();
    return stats.messages_sent < parseInt(process.env.DAILY_MESSAGE_LIMIT || 50);
  }

  canViewProfile() {
    const stats = this.getTodayStats();
    return stats.profiles_viewed < parseInt(process.env.DAILY_PROFILE_VIEW_LIMIT || 80);
  }

  incrementStat(field) {
    const today = new Date().toISOString().split('T')[0];
    db.prepare(`UPDATE daily_stats SET ${field} = ${field} + 1 WHERE date = ?`).run(today);
  }

  personalizeMessage(template, lead) {
    return template
      .replace(/{{name}}/g, lead.name?.split(' ')[0] || '')
      .replace(/{{full_name}}/g, lead.name || '')
      .replace(/{{company}}/g, lead.company || '')
      .replace(/{{headline}}/g, lead.headline || '')
      .replace(/{{location}}/g, lead.location || '');
  }

  async sendConnectionRequest(lead, noteTemplate) {
    if (!this.canSendConnection()) {
      console.log('Daily connection limit reached');
      return false;
    }

    const page = await this.browser.login();
    await page.goto(lead.profile_url, { waitUntil: 'networkidle2' });
    await this.browser.randomDelay(2000, 4000);

    this.incrementStat('profiles_viewed');

    try {
      // Click Connect button
      const connectBtn = await page.$('button[aria-label*="Connect"]') ||
                          await page.$('button.pvs-profile-actions__action[aria-label*="Connect"]');

      if (!connectBtn) {
        // Try More menu
        const moreBtn = await page.$('button[aria-label="More actions"]');
        if (moreBtn) {
          await moreBtn.click();
          await this.browser.randomDelay(1000, 2000);
          const connectOption = await page.$('div[aria-label*="Connect"]') ||
                                await page.$$eval('span.display-flex', els => 
                                  els.find(el => el.textContent.includes('Connect')));
          if (connectOption) await connectOption.click();
        }
      } else {
        await connectBtn.click();
      }

      await this.browser.randomDelay(1000, 2000);

      // Add note if template provided
      if (noteTemplate) {
        const addNoteBtn = await page.$('button[aria-label="Add a note"]');
        if (addNoteBtn) {
          await addNoteBtn.click();
          await this.browser.randomDelay(500, 1000);

          const note = this.personalizeMessage(noteTemplate, lead);
          await page.type('#custom-message', note, { delay: this.browser.randomInt(30, 80) });
          await this.browser.randomDelay(500, 1000);
        }
      }

      // Send
      const sendBtn = await page.$('button[aria-label="Send invitation"]') ||
                      await page.$('button[aria-label="Send now"]');
      if (sendBtn) {
        await sendBtn.click();
        await this.browser.randomDelay(1000, 2000);

        // Update DB
        db.prepare('UPDATE leads SET connection_status = ? WHERE id = ?').run('pending', lead.id);
        this.incrementStat('connections_sent');

        db.prepare('INSERT INTO activity_log (action_type, lead_id, details) VALUES (?, ?, ?)')
          .run('connection_sent', lead.id, `Connection request sent to ${lead.name}`);

        console.log(`Connection request sent to ${lead.name}`);
        return true;
      }
    } catch (err) {
      console.error(`Failed to connect with ${lead.name}:`, err.message);
    }

    return false;
  }

  async sendMessage(lead, messageTemplate) {
    if (!this.canSendMessage()) {
      console.log('Daily message limit reached');
      return false;
    }

    const page = await this.browser.login();
    await page.goto(lead.profile_url, { waitUntil: 'networkidle2' });
    await this.browser.randomDelay(2000, 4000);

    try {
      // Click Message button
      const messageBtn = await page.$('button[aria-label*="Message"]');
      if (!messageBtn) {
        console.log(`Cannot message ${lead.name} — not connected or button not found`);
        return false;
      }

      await messageBtn.click();
      await this.browser.randomDelay(1500, 3000);

      // Wait for message box
      await page.waitForSelector('div[role="textbox"][contenteditable="true"]', { timeout: 10000 });

      const message = this.personalizeMessage(messageTemplate, lead);

      // Type message
      const msgBox = await page.$('div[role="textbox"][contenteditable="true"]');
      await msgBox.click();
      await this.browser.randomDelay(300, 600);
      await page.keyboard.type(message, { delay: this.browser.randomInt(30, 70) });
      await this.browser.randomDelay(1000, 2000);

      // Send
      const sendBtn = await page.$('button[aria-label="Send"]') ||
                      await page.$('button.msg-form__send-button');
      if (sendBtn) {
        await sendBtn.click();
        await this.browser.randomDelay(1000, 2000);

        // Update DB
        db.prepare('UPDATE leads SET last_messaged_at = datetime("now") WHERE id = ?').run(lead.id);
        this.incrementStat('messages_sent');

        db.prepare('INSERT INTO message_log (id, lead_id, message_sent) VALUES (?, ?, ?)')
          .run(uuidv4(), lead.id, message);

        db.prepare('INSERT INTO activity_log (action_type, lead_id, details) VALUES (?, ?, ?)')
          .run('message_sent', lead.id, `Message sent to ${lead.name}`);

        console.log(`Message sent to ${lead.name}`);
        return true;
      }
    } catch (err) {
      console.error(`Failed to message ${lead.name}:`, err.message);
    }

    return false;
  }

  async runMessageSequence(campaignId) {
    const sequences = db.prepare(
      'SELECT * FROM message_sequences WHERE campaign_id = ? ORDER BY step_number'
    ).all(campaignId);

    if (!sequences.length) return;

    const leads = db.prepare(
      `SELECT * FROM leads WHERE campaign_id = ? AND connection_status = 'connected'`
    ).all(campaignId);

    for (const lead of leads) {
      if (!this.canSendMessage()) break;

      // Find next step for this lead
      const lastMessage = db.prepare(
        'SELECT * FROM message_log WHERE lead_id = ? AND sequence_id IS NOT NULL ORDER BY step_number DESC LIMIT 1'
      ).get(lead.id);

      let nextStep = 0;
      if (lastMessage) {
        nextStep = lastMessage.step_number + 1;
        // Check delay
        const daysSince = (Date.now() - new Date(lastMessage.sent_at).getTime()) / (1000 * 60 * 60 * 24);
        const sequence = sequences[lastMessage.step_number];
        if (sequence && daysSince < sequence.delay_days) continue;
      }

      const nextSequence = sequences[nextStep];
      if (!nextSequence) continue;

      const success = await this.sendMessage(lead, nextSequence.message_template);
      if (success) {
        db.prepare('UPDATE message_log SET sequence_id = ?, step_number = ? WHERE lead_id = ? AND sent_at = (SELECT MAX(sent_at) FROM message_log WHERE lead_id = ?)')
          .run(nextSequence.id, nextStep, lead.id, lead.id);
      }

      await this.browser.randomDelay(5000, 15000);
    }
  }

  async viewProfile(lead) {
    if (!this.canViewProfile()) return false;

    const page = await this.browser.login();
    await page.goto(lead.profile_url, { waitUntil: 'networkidle2' });
    await this.browser.randomDelay(3000, 6000);

    // Scroll down to simulate reading
    await page.evaluate(() => window.scrollBy(0, 500));
    await this.browser.randomDelay(2000, 4000);

    this.incrementStat('profiles_viewed');
    db.prepare('INSERT INTO activity_log (action_type, lead_id, details) VALUES (?, ?, ?)')
      .run('profile_view', lead.id, `Viewed profile of ${lead.name}`);

    return true;
  }

  async close() {
    await this.browser.close();
  }
}

module.exports = LinkedInOutreach;
