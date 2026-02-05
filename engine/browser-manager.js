import puppeteer from "puppeteer";
import logger from "../utils/logger.js";
import { mkdtempSync, rmSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";

class BrowserManager {
  constructor() {
    this.browser = null;
    this.userDataDir = null;
  }

  async launch(domain) {
    logger.info(`🧪 Lanzando navegador para dominio: ${domain}`);

    try {
      //this.userDataDir = mkdtempSync(join(tmpdir(), "puppeteer-profile-"));
      //logger.info(`📁 UserDataDir: ${this.userDataDir}`);

      this.browser = await puppeteer.launch({
        dumpio: true,
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu"
        ],
        defaultViewport: { width: 1280, height: 720 },
        //ignoreHTTPSErrors: true,
        timeout: 60000 // 2 minutos
      });

      logger.info("✅ Browser lanzado correctamente");
      return this.browser;
    } catch (error) {
      logger.error("❌ Error lanzando browser:", error);
      logger.error("Stack trace:", error.stack);
      throw new Error(`BROWSER_LAUNCH_FAILED: ${error.message}`);
    }
  }

  async newPage(browser) {
    try {
      const page = await browser.newPage();
      page.setDefaultNavigationTimeout(30000);
      page.setDefaultTimeout(30000);

      await page.setUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
        "AppleWebKit/537.36 (KHTML, like Gecko) " +
        "Chrome/120.0.0.0 Safari/537.36"
      );

      page.on("console", msg => {
        if (msg.type() === "error") logger.info(`🔴 Console error: ${msg.text()}`);
      });

      return page;
    } catch (error) {
      logger.error("❌ Error creando página:", error);
      throw new Error(`PAGE_CREATION_FAILED: ${error.message}`);
    }
  }

  async navigate(page, url) {
    logger.info(`🌍 Navegando a ${url}`);
    try {
      const response = await page.goto(url, { waitUntil: "networkidle2", timeout: 30000 });
      const statusCode = response?.status() || null;
      const finalUrl = response?.url() || url;
      const redirectUrls = response?.request().redirectChain().map(r => r.url()) || [];

      logger.info(`✅ Navegación completada: ${statusCode} - ${finalUrl}`);
      if (redirectUrls.length) logger.info(`🔄 Redirecciones: ${redirectUrls.join(" -> ")} -> ${finalUrl}`);

      return {
        success: statusCode < 400,
        statusCode,
        finalUrl,
        redirectChain: redirectUrls,
        error: statusCode >= 400 ? `HTTP ${statusCode}` : undefined,
        errorType: statusCode === 404 ? "NOT_FOUND" :
                   statusCode === 403 ? "FORBIDDEN" :
                   statusCode >= 500 ? "SERVER_ERROR" : undefined
      };
    } catch (error) {
      logger.error(`❌ Error navegando a ${url}:`, error.message);
      let errorType = "NAVIGATION_ERROR";
      if (error.message.includes("timeout")) errorType = "TIMEOUT";
      else if (error.message.includes("net::ERR_NAME_NOT_RESOLVED")) errorType = "DNS_ERROR";
      else if (error.message.includes("net::ERR_CONNECTION_REFUSED")) errorType = "CONNECTION_REFUSED";
      else if (error.message.includes("net::ERR_CERT")) errorType = "SSL_ERROR";
      else if (error.message.includes("net::ERR_ABORTED")) errorType = "ABORTED";

      return { success: false, statusCode: null, finalUrl: url, error: error.message, errorType };
    }
  }

  async close() {
    if (!this.browser) return;

    try {
      await this.browser.close();
      logger.info("🔻 Navegador cerrado correctamente");

      //if (this.userDataDir) {
        //try {
          //rmSync(this.userDataDir, { recursive: true, force: true });
          //logger.info(`🗑️ UserDataDir limpiado: ${this.userDataDir}`);
        //} catch (cleanError) {
          //logger.warn(`⚠️ No se pudo limpiar userDataDir:`, cleanError.message);
        //}
      //}
    } catch (error) {
      logger.warn(`⚠️ Error cerrando navegador:`, error.message);
    }
  }
}

export default BrowserManager;
