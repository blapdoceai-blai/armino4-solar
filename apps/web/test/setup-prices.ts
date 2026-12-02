// The website loads supplier prices from the database after sign-in (no price list in the bundle).
// Tests use the built-in lists, the same ones the reference project and save-design tests use.
import { loadDevPrices } from '../src/dev-prices';

loadDevPrices();
