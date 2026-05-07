const BrowserManager = require('./browser');
const db = require('../models/database');
const { v4: uuidv4 } = require('uuid');

class LinkedInScraper {
  constructor() {
    this.browser = new BrowserManager();
  }

  async scrapeSearchResults(searchUrl, campaignId, maxPages = 5) {
    const page = await this.browser.login();
    const leads = [];

    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const url = `${searchUrl}&page=${pageNum}`;
      await page.goto(url, { waitUntil: 'networkidle2' });
      await this.browser.randomDelay(2000, 4000);

      // Scroll to load all results
      await this.autoScroll(page);

      const results = await page.evaluate(() => {
        const items = document.querySelectorAll('.reusable-search__result-container');
        return Array.from(items).map(item => {
          const nameEl = item.querySelector('.entity-result__title-text a span[aria-hidden="true"]');
          const headlineEl = item.querySelector('.entity-result__primary-subtitle');
          const locationEl = item.querySelector('.entity-result__secondary-subtitle');
          const linkEl = item.querySelector('.entity-result__title-text a');

          return {
            name: nameEl?.textContent?.trim() || '',
            headline: headlineEl?.textContent?.trim() || '',
            location: locationEl?.textContent?.trim() || '',
            profile_url: linkEl?.href?.split('?')[0] || ''
          };
        }).filter(r => r.name && r.profile_url);
      });

      for (const result of results) {
        const id = uuidv4();
        try {
          db.prepare(`
            INSERT OR IGNORE INTO leads (id, name, headline, location, profile_url, campaign_id, status)
            VALUES (?, ?, ?, ?, ?, ?, 'scraped')
          `).run(id, result.name, result.headline, result.location, result.profile_url, campaignId);
          leads.push({ id, ...result });
        } catch (e) {
          // Duplicate profile_url, skip
        }
      }

      console.log(`Page ${pageNum}: scraped ${results.length} leads`);
      await this.browser.randomDelay(3000, 7000);
    }

    // Log activity
    db.prepare(`INSERT INTO activity_log (action_type, details) VALUES (?, ?)`)
      .run('scrape', `Scraped ${leads.length} leads from search`);

    return leads;
  }

  async autoScroll(page) {
    await page.evaluate(async () => {
      await new Promise((resolve) => {
        let totalHeight = 0;
        const distance = 300;
        const timer = setInterval(() => {
          window.scrollBy(0, distance);
          totalHeight += distance;
          if (totalHeight >= document.body.scrollHeight) {
            clearInterval(timer);
            resolve();
          }
        }, 200);
      });
    });
    await this.browser.randomDelay(1000, 2000);
  }

  async close() {
    await this.browser.close();
  }
}

module.exports = LinkedInScraper;
