import { fail, identity, input, json, now } from './http.js';

const choices = {
  gender: ['Female', 'Male', 'Other', 'Prefer not to say'],
  ageGroup: ['Under 18', '18–24', '25–34', '35–44', '45–54', '55+', 'Prefer not to say'],
  occasions: [
    'Everyday', 'Office / Work', 'College', 'Casual outings',
    'Parties / Events', 'Festive occasions', 'Vacations / Travel',
    'Sports / Activewear', 'Special occasions'
  ],
  styles: [
    'Casual', 'Minimal / Simple', 'Elegant / Classy', 'Formal',
    'Traditional / Ethnic', 'Streetwear', 'Trendy / Modern',
    'Sporty', 'Bohemian'
  ],
  colours: [
    'Black', 'White', 'Beige / Cream', 'Brown', 'Grey', 'Blue',
    'Green', 'Pink', 'Red', 'Purple', 'Pastel colours',
    'Bright colours', 'Neutral colours', 'No colour preference'
  ],
  fitPreferences: [
    'Slim / Fitted', 'Regular fit', 'Relaxed fit', 'Oversized',
    'Loose / Flowy', 'Depends on the outfit'
  ],
  priorities: [
    'Comfort', 'Fabric quality', 'Design / Appearance', 'Price',
    'Brand', 'Latest trends', 'Durability'
  ],
  budget: [
    'Budget-friendly', 'Mid-range', 'Premium', 'Luxury',
    'Depends on the product'
  ],
  buyingStyle: ['Full outfits', 'Single pieces', 'Basics in bulk'],
  salePreference: ['I wait for sales', 'I buy when I like it', 'Both']
};

function validChoice(value, allowed) {
  return value === undefined || value === '' ||
    (typeof value === 'string' && allowed.includes(value));
}

function validArray(value, allowed, maxItems = 30, maxLength = 80) {
  return Array.isArray(value) &&
    value.length <= maxItems &&
    value.every(item =>
      typeof item === 'string' &&
      item.trim().length > 0 &&
      item.length <= maxLength &&
      (!allowed || allowed.includes(item))
    ) &&
    new Set(value).size === value.length;
}


function validPreferences(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;

  return p.version === 1 &&
    validChoice(p.gender, choices.gender) &&
    validChoice(p.ageGroup, choices.ageGroup) &&
    validArray(p.occasions, choices.occasions, choices.occasions.length) &&
    validArray(p.styles, choices.styles, choices.styles.length) &&
    validArray(p.categories, null, 10) &&
    validArray(p.colours, choices.colours, choices.colours.length) &&
    (p.fitPreferences === undefined ||
      validArray(p.fitPreferences, choices.fitPreferences, choices.fitPreferences.length)) &&
    validArray(p.priorities, choices.priorities, 3) &&
    validChoice(p.budget, choices.budget) &&
    (p.buyingStyle === '' || choices.buyingStyle.includes(p.buyingStyle)) &&
    typeof p.comfortVsLooks === 'number' &&
    Number.isInteger(p.comfortVsLooks) &&
    p.comfortVsLooks >= 1 && p.comfortVsLooks <= 5 &&
    (p.salePreference === '' || choices.salePreference.includes(p.salePreference));
}


export async function stylePreferences(req, env) {
  const userId = await identity(req, env, 'google');

  if (req.method === 'GET') {
    const row = await env.DB.prepare(
      'SELECT preferences_json, updated_at FROM style_preferences WHERE user_id=?'
    ).bind(userId).first();

    if (!row) return json({ preferences: null, updatedAt: null });

    let preferences;
    try {
      preferences = JSON.parse(row.preferences_json);
    } catch {
      fail(500, 'Saved style preferences could not be read.');
    }

    if (!validPreferences(preferences)) {
      fail(500, 'Saved style preferences are invalid.');
    }

    return json({ preferences, updatedAt: row.updated_at });
  }

  if (req.method === 'PUT') {
    const data = await input(req);
    if (!validPreferences(data?.preferences)) {
      fail(400, 'The style preferences are invalid.');
    }

    const timestamp = now();
    await env.DB.prepare(`
      INSERT INTO style_preferences (user_id, preferences_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        preferences_json=excluded.preferences_json,
        updated_at=excluded.updated_at
    `).bind(userId, JSON.stringify(data.preferences), timestamp).run();

    return json({ ok: true, preferences: data.preferences, updatedAt: timestamp });
  }

  fail(405, 'Method not allowed.');
}
