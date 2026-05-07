const express = require('express');
const router = express.Router();
const db = require('../models/database');
const { v4: uuidv4 } = require('uuid');
const LinkedInScraper = require('../automation/scraper');
const LinkedInOutreach = require('../automation/outreach');

// === CAMPAIGNS ===

router.get('/campaigns', (req, res) => {
  const campaigns = db.prepare('SELECT * FROM campaigns ORDER BY created_at DESC').all();
  res.json(campaigns);
});

router.post('/campaigns', (req, res) => {
  const { name, search_url, connection_note } = req.body;
  const id = uuidv4();
  db.prepare('INSERT INTO campaigns (id, name, search_url, connection_note) VALUES (?, ?, ?, ?)')
    .run(id, name, search_url, connection_note);
  res.json({ id, name, search_url, connection_note, status: 'paused' });
});

router.put('/campaigns/:id', (req, res) => {
  const { name, search_url, connection_note, status } = req.body;
  db.prepare('UPDATE campaigns SET name = ?, search_url = ?, connection_note = ?, status = ? WHERE id = ?')
    .run(name, search_url, connection_note, status, req.params.id);
  res.json({ success: true });
});

router.delete('/campaigns/:id', (req, res) => {
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// === LEADS ===

router.get('/leads', (req, res) => {
  const { campaign_id, status } = req.query;
  let query = 'SELECT * FROM leads WHERE 1=1';
  const params = [];
  if (campaign_id) { query += ' AND campaign_id = ?'; params.push(campaign_id); }
  if (status) { query += ' AND status = ?'; params.push(status); }
  query += ' ORDER BY created_at DESC';
  res.json(db.prepare(query).all(...params));
});

router.get('/leads/count', (req, res) => {
  const counts = db.prepare(`
    SELECT campaign_id, connection_status, COUNT(*) as count 
    FROM leads GROUP BY campaign_id, connection_status
  `).all();
  res.json(counts);
});

// === MESSAGE SEQUENCES ===

router.get('/campaigns/:id/sequences', (req, res) => {
  const sequences = db.prepare(
    'SELECT * FROM message_sequences WHERE campaign_id = ? ORDER BY step_number'
  ).all(req.params.id);
  res.json(sequences);
});

router.post('/campaigns/:id/sequences', (req, res) => {
  const { message_template, delay_days, step_number } = req.body;
  const id = uuidv4();
  db.prepare(
    'INSERT INTO message_sequences (id, campaign_id, step_number, message_template, delay_days) VALUES (?, ?, ?, ?, ?)'
  ).run(id, req.params.id, step_number, message_template, delay_days || 1);
  res.json({ id, campaign_id: req.params.id, step_number, message_template, delay_days });
});

router.delete('/sequences/:id', (req, res) => {
  db.prepare('DELETE FROM message_sequences WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// === AUTOMATION ACTIONS ===

router.post('/actions/scrape', async (req, res) => {
  const { campaign_id, max_pages } = req.body;
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaign_id);
  if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

  const scraper = new LinkedInScraper();
  try {
    const leads = await scraper.scrapeSearchResults(campaign.search_url, campaign_id, max_pages || 5);
    res.json({ success: true, leads_scraped: leads.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    await scraper.close();
  }
});

router.post('/actions/connect', async (req, res) => {
  const { campaign_id, limit } = req.body;
  const campaign = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaign_id);
  if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

  const leads = db.prepare(
    `SELECT * FROM leads WHERE campaign_id = ? AND connection_status = 'none' LIMIT ?`
  ).all(campaign_id, limit || 10);

  const outreach = new LinkedInOutreach();
  let sent = 0;
  try {
    for (const lead of leads) {
      const success = await outreach.sendConnectionRequest(lead, campaign.connection_note);
      if (success) sent++;
      else break;
      await outreach.browser.randomDelay(5000, 15000);
    }
    res.json({ success: true, connections_sent: sent });
  } catch (err) {
    res.status(500).json({ error: err.message, connections_sent: sent });
  } finally {
    await outreach.close();
  }
});

router.post('/actions/message', async (req, res) => {
  const { campaign_id } = req.body;
  const outreach = new LinkedInOutreach();
  try {
    await outreach.runMessageSequence(campaign_id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    await outreach.close();
  }
});

router.post('/actions/view-profiles', async (req, res) => {
  const { campaign_id, limit } = req.body;
  const leads = db.prepare(
    `SELECT * FROM leads WHERE campaign_id = ? AND status = 'scraped' LIMIT ?`
  ).all(campaign_id, limit || 20);

  const outreach = new LinkedInOutreach();
  let viewed = 0;
  try {
    for (const lead of leads) {
      const success = await outreach.viewProfile(lead);
      if (success) viewed++;
      else break;
      await outreach.browser.randomDelay(3000, 8000);
    }
    res.json({ success: true, profiles_viewed: viewed });
  } catch (err) {
    res.status(500).json({ error: err.message, profiles_viewed: viewed });
  } finally {
    await outreach.close();
  }
});

// === ANALYTICS ===

router.get('/stats', (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const todayStats = db.prepare('SELECT * FROM daily_stats WHERE date = ?').get(today) || 
    { connections_sent: 0, messages_sent: 0, profiles_viewed: 0 };
  
  const totalLeads = db.prepare('SELECT COUNT(*) as count FROM leads').get().count;
  const totalConnected = db.prepare(`SELECT COUNT(*) as count FROM leads WHERE connection_status = 'connected'`).get().count;
  const totalMessages = db.prepare('SELECT COUNT(*) as count FROM message_log').get().count;

  const weeklyStats = db.prepare(
    `SELECT * FROM daily_stats WHERE date >= date('now', '-7 days') ORDER BY date`
  ).all();

  res.json({ today: todayStats, totalLeads, totalConnected, totalMessages, weeklyStats });
});

router.get('/activity', (req, res) => {
  const limit = req.query.limit || 50;
  const activity = db.prepare('SELECT * FROM activity_log ORDER BY created_at DESC LIMIT ?').all(limit);
  res.json(activity);
});

module.exports = router;
