const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const path = require('path');
const fs = require('fs');

puppeteer.use(StealthPlugin());

const COOKIES_PATH = path.join(__dirname, '../../data/cookies.json');

class BrowserManager {
  constructor() {
    this.browser = null;
    this.page = null;
  }

  async launch() {
    const headless = process.env.HEADLESS === 'true';
    this.browser = await puppeteer.launch({
      headless,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
        '--window-size=1366,768'
      ],
      defaultViewport: { width: 1366, height: 768 }
    });
    this.page = await this.browser.newPage();
    await this.page.setUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );
    return this.page;
  }

  async login() {
    const page = this.page || await this.launch();

    // Try loading saved cookies first
    if (fs.existsSync(COOKIES_PATH)) {
      const cookies = JSON.parse(fs.readFileSync(COOKIES_PATH, 'utf8'));
      await page.setCookie(...cookies);
      await page.goto('https://www.linkedin.com/feed/', { waitUntil: 'networkidle2' });

      if (!page.url().includes('/login')) {
        console.log('Logged in via saved cookies');
        return page;
      }
    }

    // Manual login
    await page.goto('https://www.linkedin.com/login', { waitUntil: 'networkidle2' });
    await this.randomDelay(1000, 2000);

    await page.type('#username', process.env.LINKEDIN_EMAIL, { delay: this.randomInt(50, 150) });
    await this.randomDelay(500, 1000);
    await page.type('#password', process.env.LINKEDIN_PASSWORD, { delay: this.randomInt(50, 150) });
    await this.randomDelay(500, 1500);

    await page.click('[data-litms-control-urn="login-submit"]');
    await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30000 });

    // Check for verification challenge
    if (page.url().includes('checkpoint')) {
      console.log('LinkedIn requires verification. Please complete it manually in the browser.');
      await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 120000 });
    }

    // Save cookies
    const cookies = await page.cookies();
    fs.mkdirSync(path.dirname(COOKIES_PATH), { recursive: true });
    fs.writeFileSync(COOKIES_PATH, JSON.stringify(cookies, null, 2));
    console.log('Login successful, cookies saved');

    return page;
  }

  async randomDelay(min, max) {
    const delay = this.randomInt(min || parseInt(process.env.MIN_DELAY_MS), max || parseInt(process.env.MAX_DELAY_MS));
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  async close() {
    if (this.browser) await this.browser.close();
  }
}

module.exports = BrowserManager;
