import { config } from '../config.js';
import * as scrape from './scrapecreators.js';
import * as fixture from './fixture.js';

const impl = config.collector === 'fixture' ? fixture : scrape;
export const collectorName = config.collector;
export const resolvePage = impl.resolvePage;
export const fetchAds = impl.fetchAds;
export const fetchOne = impl.fetchOne;
export const toAd = raw => (raw.__normalized ? raw.__normalized : scrape.normalizeAd(raw));
