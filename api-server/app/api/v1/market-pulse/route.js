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
    const city = searchParams.get('city') || 'Beograd';
    const neighborhood = searchParams.get('neighborhood');
    const listing_type = searchParams.get('listing_type');
    const property_type = searchParams.get('property_type');

    // Build query
    let query = supabase
        .from('raw_listings')
        .select('price, size_m2, source')
        .eq('city', city)
        .gt('price', 0)
        .gt('size_m2', 0);

    if (neighborhood)  query = query.ilike('neighborhood', `%${neighborhood}%`);
    if (listing_type)  query = query.eq('listing_type', listing_type);
    if (property_type) query = query.eq('property_type', property_type);

    const { data, error } = await query;

    if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data || data.length === 0) {
        return NextResponse.json({ error: `No data found for the specified filters.` }, { status: 404 });
    }

    // Calculate average price per m²
    const totalPricePerM2 = data.reduce((sum, listing) => {
        return sum + (listing.price / listing.size_m2);
    }, 0);
    const average_price_m2 = parseFloat((totalPricePerM2 / data.length).toFixed(2));

    // Get unique sources
    const data_sources = [...new Set(data.map(l => l.source))];

    return NextResponse.json({
        city,
        neighborhood: neighborhood || 'All',
        listing_type: listing_type || 'All',
        property_type: property_type || 'All',
        average_price_m2,
        total_active_listings: data.length,
        data_sources,
        last_updated: new Date().toISOString(),
    });
}
