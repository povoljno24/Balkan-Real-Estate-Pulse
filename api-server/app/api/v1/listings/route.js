import { supabase } from '@/lib/supabase';
import { NextResponse } from 'next/server';

export async function GET(request) {
    // 1. RapidAPI Proxy Security Validation
    const expectedSecret = process.env.RAPIDAPI_PROXY_SECRET;
    if (expectedSecret) {
        const providedSecret = request.headers.get('x-rapidapi-proxy-secret');
        if (!providedSecret || providedSecret !== expectedSecret) {
            return NextResponse.json(
                { error: 'Unauthorized. Access blocked by RapidAPI API Gateway Proxy Security.' },
                { status: 401 }
            );
        }
    }

    const { searchParams } = new URL(request.url);

    // Pagination
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '20'), 100); // Max 100 per page
    const offset = (page - 1) * limit;

    // Filters
    const city = searchParams.get('city');
    const neighborhood = searchParams.get('neighborhood');
    const listing_type = searchParams.get('listing_type');
    const property_type = searchParams.get('property_type');
    const source = searchParams.get('source');
    const min_price = searchParams.get('min_price');
    const max_price = searchParams.get('max_price');
    const min_size = searchParams.get('min_size');
    const max_size = searchParams.get('max_size');
    const deduplicate = searchParams.get('deduplicate') === 'true';

    // Build query
    let query = supabase
        .from('raw_listings')
        .select('id, external_id, source, title, price, size_m2, city, neighborhood, listing_type, property_type, url, created_at', { count: 'exact' })
        .gt('price', 0)
        .gt('size_m2', 0)
        .order('created_at', { ascending: false });

    // Apply optional filters
    if (city)          query = query.ilike('city', `%${city}%`);
    if (neighborhood)  query = query.ilike('neighborhood', `%${neighborhood}%`);
    if (listing_type)  query = query.eq('listing_type', listing_type);
    if (property_type) query = query.eq('property_type', property_type);
    if (source)        query = query.eq('source', source);
    if (min_price)     query = query.gte('price', parseFloat(min_price));
    if (max_price)     query = query.lte('price', parseFloat(max_price));
    if (min_size)      query = query.gte('size_m2', parseFloat(min_size));
    if (max_size)      query = query.lte('size_m2', parseFloat(max_size));

    // If deduplication is enabled, fetch a larger batch to cluster duplicates server-side
    if (deduplicate) {
        query = query.limit(500); // grab top 500 matching to deduplicate
    } else {
        query = query.range(offset, offset + limit - 1);
    }

    const { data, error, count } = await query;

    if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }

    let processedData = data || [];
    let totalResults = count;
    let totalPages = Math.ceil(count / limit);

    // Apply Smart Deduplication Merge Algorithm
    if (deduplicate && processedData.length > 0) {
        const uniqueMap = new Map();

        for (const item of processedData) {
            // Key based on identical price, size, and neighborhood
            const key = `${item.price}_${item.size_m2}_${item.neighborhood || 'General'}`;
            if (uniqueMap.has(key)) {
                const existing = uniqueMap.get(key);
                // Ensure sources array exists and add new unique source
                if (!existing.sources) {
                    existing.sources = [existing.source];
                }
                if (!existing.sources.includes(item.source)) {
                    existing.sources.push(item.source);
                }
            } else {
                uniqueMap.set(key, {
                    ...item,
                    sources: [item.source]
                });
            }
        }

        const deduplicatedArray = Array.from(uniqueMap.values());
        totalResults = deduplicatedArray.length;
        totalPages = Math.ceil(totalResults / limit);
        // Apply manual pagination slice on the deduplicated array
        processedData = deduplicatedArray.slice(offset, offset + limit);
    }

    return NextResponse.json({
        page,
        limit,
        deduplicated_mode: deduplicate,
        total_results: totalResults,
        total_pages: totalPages || 1,
        data: processedData,
    });
}
