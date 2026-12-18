import { config } from '../config.js';
import * as scrape from './scrapecreators.js';
import * as fixture from './fixture.js';

const impl = config.collector === 'fixture' ? fixture : scrape;

export const collectorName = config.collector;
export const { resolvePage, fetchAdsPage, fetchOne } = impl;
export const { CollectorError } = scrape;
/** Raw record -> ad. Fixture records are already normalised. */
export const toAd = raw => (raw.__normalized ? raw.__normalized : scrape.normalizeAd(raw));
