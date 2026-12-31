import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildCoverCandidates,
  extractDescriptionText,
  fetchCoverBlob,
  fetchWorkSummary,
  lookupByIsbn,
  normalizeSearchDoc,
  searchBooks,
} from './openLibrary';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('extractDescriptionText', () => {
  it('metin, nesne ve dizileri düz metne çevirir', () => {
    expect(extractDescriptionText('  Merhaba dünya.  ')).toBe('Merhaba dünya.');
    expect(extractDescriptionText({ type: '/type/text', value: ' Açıklama metni. ' })).toBe('Açıklama metni.');
    expect(extractDescriptionText(['Birinci parça.', { value: 'İkinci parça.' }])).toBe(
      'Birinci parça.\n\nİkinci parça.',
    );
    expect(extractDescriptionText({ value: 42 })).toBe('');
    expect(extractDescriptionText(null)).toBe('');
    expect(extractDescriptionText(undefined)).toBe('');
  });
});

describe('buildCoverCandidates', () => {
  it('ISBN ve kapak kimliğinden aday adresleri sırayla üretir', () => {
    expect(buildCoverCandidates({ isbn: '978-975-080-714-5', coverId: 1234 })).toEqual([
      'https://covers.openlibrary.org/b/isbn/9789750807145-L.jpg?default=false',
      'https://covers.openlibrary.org/b/id/1234-L.jpg?default=false',
    ]);
  });

  it('geçersiz veya eksik alanları atlar', () => {
    expect(buildCoverCandidates({})).toEqual([]);
    expect(buildCoverCandidates({ isbn: '123', coverId: 0 })).toEqual([]);
    expect(buildCoverCandidates({ isbn: '0306406152' })).toEqual([
      'https://covers.openlibrary.org/b/isbn/0306406152-L.jpg?default=false',
    ]);
  });
});

describe('normalizeSearchDoc', () => {
  it('geçerli arama belgesini uygulama modeline çevirir', () => {
    const result = normalizeSearchDoc({
      key: '/works/OL123W',
      title: '  İnce Memed 1 ',
      author_name: ['Yaşar Kemal', 'Başka Yazar'],
      first_publish_year: 1955,
      number_of_pages_median: 432,
      isbn: ['0306406152', '9789750807145', '9789750807146', '978-975-080-714-5', 123],
      cover_i: 9876,
    });

    expect(result).toEqual({
      key: '/works/OL123W',
      title: 'İnce Memed 1',
      author: 'Yaşar Kemal',
      firstPublishYear: 1955,
      pages: 432,
      isbns: ['9789750807145', '0306406152'],
      coverId: 9876,
      coverUrl: 'https://covers.openlibrary.org/b/id/9876-L.jpg?default=false',
    });
  });

  it('eksik zorunlu alanlarda null, eksik isteğe bağlı alanlarda güvenli değer döner', () => {
    expect(normalizeSearchDoc(null)).toBeNull();
    expect(normalizeSearchDoc({ key: '/works/OL1W' })).toBeNull();
    expect(normalizeSearchDoc({ title: 'Başlıksız' })).toBeNull();

    expect(normalizeSearchDoc({ key: '/works/OL2W', title: 'Sade Kitap' })).toEqual({
      key: '/works/OL2W',
      title: 'Sade Kitap',
      author: '',
      firstPublishYear: null,
      pages: null,
      isbns: [],
      coverId: null,
      coverUrl: null,
    });
  });
});

describe('lookupByIsbn', () => {
  it('baskı kaydını, eser özetini ve yazar adını getirir', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/isbn/9789753638029.json')) {
        return jsonResponse({
          key: '/books/OL1M',
          title: 'Kürk Mantolu Madonna',
          number_of_pages: 160,
          publish_date: '1998',
          works: [{ key: '/works/OL1W' }],
          authors: [{ key: '/authors/OL1A' }],
          covers: [0, 4321],
        });
      }
      if (url.endsWith('/works/OL1W.json')) {
        return jsonResponse({ description: { type: '/type/text', value: 'Berlin’de geçen sessiz bir aşk hikâyesi.' } });
      }
      if (url.endsWith('/authors/OL1A.json')) {
        return jsonResponse({ name: 'Sabahattin Ali' });
      }
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await lookupByIsbn('978-975-363-802-9');
    expect(result).toEqual({
      isbn: '9789753638029',
      title: 'Kürk Mantolu Madonna',
      author: 'Sabahattin Ali',
      pages: 160,
      publishedYear: 1998,
      summary: 'Berlin’de geçen sessiz bir aşk hikâyesi.',
      coverCandidates: [
        'https://covers.openlibrary.org/b/isbn/9789753638029-L.jpg?default=false',
        'https://covers.openlibrary.org/b/id/4321-L.jpg?default=false',
      ],
      coverUrl: 'https://covers.openlibrary.org/b/isbn/9789753638029-L.jpg?default=false',
      workKey: '/works/OL1W',
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('geçersiz ISBN için ağ isteği yapmaz', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(lookupByIsbn('9789750807146')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('kayıt yoksa null döner, özet ve yazar hatalarında boş metin kullanır', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    );
    await expect(lookupByIsbn('9789750807145')).resolves.toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/isbn/9789750807145.json')) {
          return jsonResponse({
            title: 'İnce Memed 1',
            works: [{ key: '/works/OL1W' }],
            authors: [{ key: '/authors/OL1A' }],
          });
        }
        return new Response('', { status: 500 });
      }),
    );
    const result = await lookupByIsbn('9789750807145');
    expect(result).toMatchObject({ title: 'İnce Memed 1', author: '', summary: '', pages: null });
  });

  it('iptal edilen isteği AbortError ile bildirir', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    controller.abort();
    await expect(fetchWorkSummary('/works/OL1W', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('searchBooks', () => {
  it('arama alanlarını ve limiti gönderir, bozuk belgeleri atlar', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => {
      return jsonResponse({
        docs: [
          {
            key: '/works/OL1W',
            title: 'Tutunamayanlar',
            author_name: ['Oğuz Atay'],
            first_publish_year: 1971,
            number_of_pages_median: 724,
            isbn: ['9789754700114'],
            cover_i: 111,
          },
          { key: '/works/OL2W' },
        ],
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchBooks('  tutunamayanlar ');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ key: '/works/OL1W', title: 'Tutunamayanlar', author: 'Oğuz Atay' });

    const requestUrl = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(requestUrl.origin + requestUrl.pathname).toBe('https://openlibrary.org/search.json');
    expect(requestUrl.searchParams.get('q')).toBe('tutunamayanlar');
    expect(requestUrl.searchParams.get('fields')).toBe(
      'key,title,author_name,first_publish_year,number_of_pages_median,isbn,cover_i',
    );
    expect(requestUrl.searchParams.get('limit')).toBe('12');
  });

  it('boş sorguda ağ isteği yapmaz', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(searchBooks('   ')).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchCoverBlob', () => {
  it('başarısız ve küçük adayları atlar, geçerli görsel yoksa null döner', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response(new Blob(['küçük'], { type: 'image/jpeg' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      fetchCoverBlob([
        'https://covers.openlibrary.org/b/isbn/9789750807145-L.jpg?default=false',
        'https://covers.openlibrary.org/b/id/99-L.jpg?default=false',
      ]),
    ).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
