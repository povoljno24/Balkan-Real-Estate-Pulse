import { supabase } from '@/lib/supabase';
import { NextResponse } from 'next/server';

export async function POST(request) {
    // Optional Cron Authorization verification
    const expectedSecret = process.env.CRON_SECRET;
    if (expectedSecret) {
        const authHeader = request.headers.get('authorization');
        if (!authHeader || authHeader !== `Bearer ${expectedSecret}`) {
            return NextResponse.json({ error: 'Unauthorized Cron Trigger.' }, { status: 401 });
        }
    }

    // 1. Fetch all valid listings
    const { data: listings, error: fetchError } = await supabase
        .from('raw_listings')
        .select('price, size_m2, city, neighborhood')
        .gt('price', 0)
        .gt('size_m2', 0);

    if (fetchError) {
        return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    if (!listings || listings.length === 0) {
        return NextResponse.json({ message: 'No active listings available to aggregate.' }, { status: 200 });
    }

    // 2. Aggregate statistics grouped by city + neighborhood
    const groups = new Map();

    for (const item of listings) {
        const city = item.city || 'Beograd';
        const neighborhood = item.neighborhood || 'General';
        const key = `${city}_${neighborhood}`;

        if (!groups.has(key)) {
            groups.set(key, {
                city,
                neighborhood,
                totalPricePerM2: 0,
                count: 0
            });
        }

        const current = groups.get(key);
        current.totalPricePerM2 += (item.price / item.size_m2);
        current.count += 1;
    }

    // 3. Prepare rows for insertion into neighborhood_stats
    const snapshotDate = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    const statsRows = [];

    for (const group of groups.values()) {
        const avg_price_per_m2 = parseFloat((group.totalPricePerM2 / group.count).toFixed(2));
        statsRows.push({
            city: group.city,
            neighborhood: group.neighborhood,
            avg_price_per_m2,
            listing_count: group.count,
            snapshot_date: snapshotDate
        });
    }

    // 4. Upsert into Supabase (requires unique constraint on city, neighborhood, snapshot_date)
    // Supabase upsert requires specifying the onConflict column/constraint if duplicate check is desired
    // Let's do standard insert or upsert. If unique constraint fails, we can ignore or return success
    let insertedCount = 0;
    for (const row of statsRows) {
        // Simple select/update or upsert approach
        const { data: existing } = await supabase
            .from('neighborhood_stats')
            .select('id')
            .eq('city', row.city)
            .eq('neighborhood', row.neighborhood)
            .eq('snapshot_date', row.snapshot_date)
            .single();

        if (existing) {
            await supabase
                .from('neighborhood_stats')
                .update({ avg_price_per_m2: row.avg_price_per_m2, listing_count: row.listing_count })
                .eq('id', existing.id);
            insertedCount++;
        } else {
            const { error: insertError } = await supabase
                .from('neighborhood_stats')
                .insert([row]);
            if (!insertError) insertedCount++;
        }
    }

    return NextResponse.json({
        success: true,
        snapshot_date: snapshotDate,
        total_groups_processed: statsRows.length,
        rows_saved: insertedCount,
        timestamp: new Date().toISOString()
    });
}
