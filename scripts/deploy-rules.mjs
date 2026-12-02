// Publish firestore.rules to the Firebase project in the service-account key file.
// Usage: FIREBASE_KEY_FILE=firebase-service-account.json npm run rules:deploy
// NOTE: this REPLACES the project's Firestore rules. If the project also hosts other apps,
// merge their rules into firestore.rules first.
import { readFileSync } from 'node:fs';
import { cert, initializeApp } from 'firebase-admin/app';
import { getSecurityRules } from 'firebase-admin/security-rules';

const key = JSON.parse(readFileSync(process.env.FIREBASE_KEY_FILE ?? 'firebase-service-account.json', 'utf8'));
initializeApp({ credential: cert(key), projectId: key.project_id });
const source = readFileSync('firestore.rules', 'utf8');
const ruleset = await getSecurityRules().releaseFirestoreRulesetFromSource(source);
console.log(`Released Firestore rules ${ruleset.name} to ${key.project_id}`);
