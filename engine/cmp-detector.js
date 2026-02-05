// engine/cmp-detector.js

import { sleep } from "../utils/sleep.js";
import logger from "../utils/logger.js";

class CMPDetector {
  constructor(page) {
    if (!page) {
      throw new Error("CMPDetector necesita un Page válido pero recibió undefined/null");
    }
    this.page = page;
  }

  async detect() {
    logger.info("👉 Buscando CMP automáticamente…");

    // Esperar por si el banner no ha cargado aún
    await sleep(1200);

    // ---------------------
    // ONETRUST
    // ---------------------
    if (await this.page.$("#onetrust-accept-btn-handler")) {
      return { type: "ONETRUST", selector: "#onetrust-accept-btn-handler" };
    }

    // ---------------------
    // DIDOMI
    // ---------------------
    if (await this.page.$("#didomi-notice-agree-button")) {
      return { type: "DIDOMI", selector: "#didomi-notice-agree-button" };
    }

    // ---------------------
    // GENÉRICO (compatible con Puppeteer)
    // *No usa :has-text porque NO funciona en Puppeteer*
    // ---------------------
    const genericButtons = await this.page.$$("button");

    for (const btn of genericButtons) {
      const text = (await this.page.evaluate(el => el.innerText || "", btn)).toLowerCase();

      if (
        text.includes("acept") ||
        text.includes("accept") ||
        text.includes("allow") ||
        text.includes("consent") ||
        text.includes("Aceito") ||
        text.includes("Aceptar")
      ) {
        return { type: "GENERIC", element: btn };
      }
    }

    return null;
  }

  async accept() {
    const cmp = await this.detect();

    if (!cmp) {
      logger.info("ℹ️ No se detectó CMP");
      return;
    }

    logger.info(`🟢 CMP detectado: ${cmp.type} → aceptando…`);

    switch (cmp.type) {

      case "ONETRUST":
      case "DIDOMI":
        await this.page.click(cmp.selector);
        break;

      case "GENERIC":
        if (cmp.element) {
          await cmp.element.click();
        }
        break;
    }

    await sleep(1000);
  }
}

export default CMPDetector;
