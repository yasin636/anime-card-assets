// Registers the TSX/TS babel loader for integration tests.
// Run: node --import ./test/register.mjs --test test/feedScreen.integration.test.tsx
import {register} from 'node:module';
// The economy endpoint is read at module-evaluation time by EconomyProvider.
process.env.EXPO_PUBLIC_ECONOMY_API_URL = process.env.EXPO_PUBLIC_ECONOMY_API_URL || 'https://economy.test';
register(new URL('./loader.mjs', import.meta.url).href, import.meta.url);
