import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import client from '../api/client';

export default function useAuctionCatalog() {
    const [searchParams, setSearchParams] = useSearchParams();
    const currentStatus = searchParams.get('status') || '';
    const currentCategory = searchParams.get('category_id') || '';
    const [categories, setCategories] = useState([]);
    const [auctions, setAuctions] = useState([]);
    const [revision, setRevision] = useState(0);

    useEffect(() => {
        client.get('/auctions/categories').then(res => setCategories(res.data)).catch(console.error);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const params = { status: currentStatus || undefined, category_id: currentCategory || undefined };
        client.get('/auctions', { params, signal: controller.signal })
            .then(({ data }) => {
                if (!controller.signal.aborted) setAuctions(data);
            })
            .catch(error => {
                if (!controller.signal.aborted) console.error(error);
            });
        return () => controller.abort();
    }, [currentStatus, currentCategory, revision]);

    // If a socket event is missed, check the nearest deadline once for the entire list.
    useEffect(() => {
        const now = Date.now();
        let delay = 60000;
        for (const auction of auctions) {
            if (auction.status !== 'PENDING' && auction.status !== 'ACTIVE') continue;
            const target = Date.parse(auction.status === 'PENDING' ? auction.start_time : auction.end_time);
            if (Number.isFinite(target)) {
                delay = Math.min(delay, target > now ? target - now + 1200 : 5000);
            }
        }
        const timer = setTimeout(() => setRevision(value => value + 1), delay);
        return () => clearTimeout(timer);
    }, [auctions, revision]);

    useEffect(() => {
        let socket;
        let reconnect;
        let pending;
        let stopped = false;
        // One refresh for a batch of changes, including when the current filter is empty.
        const refresh = () => {
            if (stopped || pending) return;
            pending = setTimeout(() => {
                pending = null;
                setRevision(value => value + 1);
            }, 100);
        };
        const connect = () => {
            const url = new URL('/auctions/ws', client.defaults.baseURL);
            url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
            socket = new WebSocket(url);
            socket.onopen = refresh;
            socket.onmessage = event => {
                if (JSON.parse(event.data).type === 'catalog_changed') refresh();
            };
            socket.onclose = () => {
                if (!stopped) reconnect = setTimeout(() => {
                    refresh();
                    connect();
                }, 3000);
            };
        };
        connect();
        window.addEventListener('focus', refresh);
        return () => {
            stopped = true;
            clearTimeout(reconnect);
            clearTimeout(pending);
            window.removeEventListener('focus', refresh);
            socket.close();
        };
    }, []);

    const updateFilter = (key, value) => {
        const params = new URLSearchParams(searchParams);
        if (value) params.set(key, value);
        else params.delete(key);
        setSearchParams(params);
    };

    const resetFilters = () => {
        const params = new URLSearchParams(searchParams);
        params.delete('status');
        params.delete('category_id');
        setSearchParams(params);
    };

    return { auctions, categories, currentStatus, currentCategory, updateFilter, resetFilters };
}
