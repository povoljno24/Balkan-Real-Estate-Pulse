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
    const start_date = searchParams.get('start_date');
    const end_date = searchParams.get('end_date');

    // Build query
    let query = supabase
        .from('neighborhood_stats')
        .select('city, neighborhood, avg_price_per_m2, listing_count, snapshot_date')
        .eq('city', city)
        .order('snapshot_date', { ascending: true });

    if (neighborhood) query = query.ilike('neighborhood', `%${neighborhood}%`);
    if (start_date)   query = query.gte('snapshot_date', start_date);
    if (end_date)     query = query.lte('snapshot_date', end_date);

    // Limit to prevent excessive querying, max 365 rows per request
    query = query.limit(365);

    const { data, error } = await query;

    if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data || data.length === 0) {
        return NextResponse.json(
            { message: 'No historical trends data found matching the parameters.', data: [] },
            { status: 200 }
        );
    }

    return NextResponse.json({
        city,
        neighborhood: neighborhood || 'All',
        total_snapshots: data.length,
        start_date: data[0]?.snapshot_date || null,
        end_date: data[data.length - 1]?.snapshot_date || null,
        trends: data
    });
}
