import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

function labelText(label: unknown) {
  return label && typeof label === 'object' && 'text' in label && typeof label.text === 'string'
    ? label.text.trim()
    : '';
}

function addressText(item: unknown) {
  if (!item || typeof item !== 'object') return;
  const address = 'address' in item ? item.address : null;
  if (address && typeof address === 'object' && 'formatted_address' in address) {
    const text = address.formatted_address;
    if (typeof text === 'string' && text.trim() && text.trim().length <= 120) return text.trim();
  }
  const title = 'title' in item ? labelText(item.title) : '';
  if (!title) return;
  const subtitle = 'subtitle' in item ? labelText(item.subtitle) : '';
  const fallback = subtitle ? title + ', ' + subtitle : title;
  if (fallback.length <= 120) return fallback;
}

@Injectable()
export class AddressService {
  private readonly usage = new Map<string, { until: number; count: number }>();

  async suggest(staffId: string, query: unknown) {
    const key = process.env.YANDEX_SUGGEST_API_KEY?.trim();
    if (!key) return { available: false, addresses: [] };
    const text = typeof query === 'string' ? query.trim() : '';
    if (text.length < 3 || text.length > 120) return { available: true, addresses: [] };
    const now = Date.now();
    const previous = this.usage.get(staffId);
    const window = previous && previous.until > now ? previous : { until: now + 60_000, count: 0 };
    if (++window.count > 60)
      throw new HttpException('Слишком много запросов адресов', HttpStatus.TOO_MANY_REQUESTS);
    this.usage.set(staffId, window);

    const url = new URL('https://suggest-maps.yandex.ru/v1/suggest');
    url.search = new URLSearchParams({
      apikey: key,
      text,
      lang: 'ru',
      types: 'geo',
      print_address: '1',
      results: '6',
      ll: '44.68,43.02',
      spn: '2,1.5',
    }).toString();
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3500), redirect: 'error' });
      if (!response.ok) return { available: false, addresses: [] };
      const body: unknown = await response.json();
      const addresses = new Set<string>();
      if (body && typeof body === 'object' && 'results' in body && Array.isArray(body.results)) {
        for (const result of body.results.slice(0, 6)) {
          const label = addressText(result);
          if (label) addresses.add(label);
        }
      }
      return { available: true, addresses: [...addresses] };
    } catch {
      return { available: false, addresses: [] };
    }
  }
}
