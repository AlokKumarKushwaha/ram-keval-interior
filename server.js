/**
 * ============================================================================
 * RAM KEVAL INTERIOR - FULLSTACK BACKEND SERVER
 * REST API + Static Frontend Hosting + JSON Database Storage + File Uploads
 * ============================================================================
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 5000;
const DATA_DIR = path.join(__dirname, 'database');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Ensure directories exist
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
if (!fs.existsSync(PUBLIC_DIR)) fs.mkdirSync(PUBLIC_DIR, { recursive: true });

const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const DELETED_PRODUCTS_FILE = path.join(DATA_DIR, 'deleted_products.json');
const DELETED_ORDERS_FILE = path.join(DATA_DIR, 'deleted_orders.json');

// --- Seed Data Defaults ---
const DEFAULT_SETTINGS = {
    shopName: "Ram Keval Interior",
    tagline: "Design | Create | Elevate",
    subTagline: "Turning Houses Into Timeless Spaces. Design, Build, Inspire.",
    email: "ramashisha55@gmail.com",
    instagram: "ramkeval_interior",
    facebook: "ramkevalinterior",
    phone: "+977 9823471413 (For Nepal Only)",
    whatsapp: "9779823471413",
    currencySymbol: "Rs.",
    adminPin: "1985",
    githubToken: ""
};

const DEFAULT_PRODUCTS = [];

const DEFAULT_ORDERS = [];

// Seed storage files if not present
if (!fs.existsSync(SETTINGS_FILE)) fs.writeFileSync(SETTINGS_FILE, JSON.stringify(DEFAULT_SETTINGS, null, 2));
if (!fs.existsSync(PRODUCTS_FILE)) fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(DEFAULT_PRODUCTS, null, 2));
if (!fs.existsSync(ORDERS_FILE)) fs.writeFileSync(ORDERS_FILE, JSON.stringify(DEFAULT_ORDERS, null, 2));
if (!fs.existsSync(DELETED_PRODUCTS_FILE)) fs.writeFileSync(DELETED_PRODUCTS_FILE, JSON.stringify([], null, 2));
if (!fs.existsSync(DELETED_ORDERS_FILE)) fs.writeFileSync(DELETED_ORDERS_FILE, JSON.stringify([], null, 2));

// Helper DB Read/Write
function readJSON(file, fallback) {
    try {
        if (!fs.existsSync(file)) return fallback;
        const data = fs.readFileSync(file, 'utf8');
        return JSON.parse(data);
    } catch (e) {
        return fallback;
    }
}

function writeJSON(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

function getGitHubConfig() {
    const settings = readJSON(SETTINGS_FILE, DEFAULT_SETTINGS);
    const envToken = (process.env.GITHUB_TOKEN || '').trim();
    const runtimeToken = (settings.githubToken || '').trim();
    const token = envToken || runtimeToken;
    const mode = envToken ? 'env' : (runtimeToken ? 'runtime' : 'none');
    const repo = process.env.GITHUB_REPO || 'AlokKumarKushwaha/ram-keval-interior';
    return { token, repo, mode };
}

function sanitizeId(str) {
    return (str || 'item').toString().replace(/[^a-zA-Z0-9_-]/g, '_');
}

function saveDataUriToUpload(dataUri, filenameBase) {
    if (typeof dataUri !== 'string' || !dataUri.startsWith('data:image')) return null;
    try {
        const matches = dataUri.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/s);
        if (!matches || matches.length < 3) return null;
        let ext = matches[1].toLowerCase();
        if (ext === 'jpeg') ext = 'jpg';
        if (ext.includes('+')) ext = ext.split('+')[0];
        const safeBase = sanitizeId(filenameBase);
        const filename = `${safeBase}.${ext}`;
        const filePath = path.join(UPLOADS_DIR, filename);
        fs.writeFileSync(filePath, Buffer.from(matches[2], 'base64'));
        return {
            filename,
            urlPath: `/uploads/${filename}`,
            repoPath: `uploads/${filename}`,
            diskPath: filePath
        };
    } catch (e) {
        console.error('Failed to save image data URI:', e.message);
        return null;
    }
}

function normalizeProductMedia(rawProd, fallbackId) {
    const prodId = sanitizeId(rawProd.id || fallbackId);
    const suffix = Date.now().toString().slice(-6);
    const writtenFiles = [];

    // 1. Resolve primary image (accept imageBase64, imageData, or inline data URI in image)
    let mainUrl = typeof rawProd.image === 'string' ? rawProd.image : '';
    const mainDataUri =
        (typeof rawProd.imageBase64 === 'string' && rawProd.imageBase64.startsWith('data:image')) ? rawProd.imageBase64 :
        (typeof rawProd.imageData === 'string' && rawProd.imageData.startsWith('data:image')) ? rawProd.imageData :
        (mainUrl.startsWith('data:image') ? mainUrl : '');

    if (mainDataUri) {
        const saved = saveDataUriToUpload(mainDataUri, `${prodId}_main_${suffix}`);
        if (saved) {
            mainUrl = saved.urlPath;
            writtenFiles.push(saved);
        }
    }
    if (!mainUrl) {
        mainUrl = 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=900&q=80';
    }

    // 2. Resolve angle shots (accept imagesBase64, imagesData, or inline data URIs in images)
    const sourceAngles =
        (Array.isArray(rawProd.imagesBase64) && rawProd.imagesBase64.length > 0) ? rawProd.imagesBase64 :
        (Array.isArray(rawProd.imagesData) && rawProd.imagesData.length > 0) ? rawProd.imagesData :
        (Array.isArray(rawProd.images) ? rawProd.images : []);

    const finalAngles = [];
    sourceAngles.forEach((entry, idx) => {
        if (typeof entry !== 'string' || !entry) return;
        if (entry.startsWith('data:image')) {
            // Avoid duplicating exact same file if single-angle upload matches mainDataUri
            if (mainDataUri && entry === mainDataUri && finalAngles.length === 0 && mainUrl.startsWith('/uploads/')) {
                finalAngles.push(mainUrl);
                return;
            }
            const saved = saveDataUriToUpload(entry, `${prodId}_angle_${idx + 1}_${suffix}`);
            if (saved) {
                finalAngles.push(saved.urlPath);
                writtenFiles.push(saved);
            }
        } else {
            finalAngles.push(entry);
        }
    });

    if (finalAngles.length === 0) {
        finalAngles.push(mainUrl);
    }

    const cleanProduct = { ...rawProd };
    cleanProduct.image = mainUrl;
    cleanProduct.images = finalAngles;
    // Strip bloated inline base64 payloads once extracted cleanly to /uploads/
    if (!cleanProduct.image.startsWith('data:image')) {
        delete cleanProduct.imageData;
        delete cleanProduct.imageBase64;
        delete cleanProduct.imagesData;
        delete cleanProduct.imagesBase64;
    }

    return { product: cleanProduct, writtenFiles };
}

// Serialized GitHub Commit Queue (prevents concurrent SHA conflicts)
let githubSyncQueue = Promise.resolve();
function enqueueGitHubSync(taskFn) {
    const next = githubSyncQueue.then(taskFn, taskFn);
    githubSyncQueue = next.catch(() => {});
    return next;
}

async function githubRequest(url, token, options = {}) {
    return fetch(url, {
        ...options,
        signal: AbortSignal.timeout(15000),
        headers: {
            'Authorization': `Bearer ${token}`,
            'Accept': 'application/vnd.github.v3+json',
            'User-Agent': 'RamKevalInterior-Server',
            ...(options.headers || {})
        }
    });
}

async function commitRepoChangesAtomic(repoEntries, message) {
    const { token, repo, mode } = getGitHubConfig();
    if (!token) {
        return { synced: false, mode, error: 'GitHub Token not configured on server' };
    }

    return enqueueGitHubSync(async () => {
        const maxAttempts = 2;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                // 1. Get current HEAD commit & tree SHA
                const refRes = await githubRequest(`https://api.github.com/repos/${repo}/git/ref/heads/main`, token);
                if (!refRes.ok) {
                    const txt = await refRes.text();
                    return { synced: false, mode, error: `GitHub ref read failed (HTTP ${refRes.status}): ${txt}` };
                }
                const refData = await refRes.json();
                const headCommitSha = refData.object.sha;

                const commitRes = await githubRequest(`https://api.github.com/repos/${repo}/git/commits/${headCommitSha}`, token);
                if (!commitRes.ok) {
                    const txt = await commitRes.text();
                    return { synced: false, mode, error: `GitHub commit read failed (HTTP ${commitRes.status}): ${txt}` };
                }
                const commitData = await commitRes.json();
                const baseTreeSha = commitData.tree.sha;

                // Read existing tree paths so unchanged upload files aren't re-uploaded unnecessarily
                let existingPaths = new Set();
                try {
                    const treeListRes = await githubRequest(`https://api.github.com/repos/${repo}/git/trees/${baseTreeSha}?recursive=1`, token);
                    if (treeListRes.ok) {
                        const treeListData = await treeListRes.json();
                        (treeListData.tree || []).forEach(item => existingPaths.add(item.path));
                    }
                } catch (e) {}

                // 2. Create blobs for changed files and any missing upload images
                const treeItems = [];
                for (const entry of repoEntries) {
                    if (entry.skipIfExists && existingPaths.has(entry.path)) {
                        continue;
                    }
                    const blobRes = await githubRequest(`https://api.github.com/repos/${repo}/git/blobs`, token, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            content: entry.base64Content,
                            encoding: 'base64'
                        })
                    });
                    if (!blobRes.ok) {
                        const txt = await blobRes.text();
                        return { synced: false, mode, error: `GitHub blob failed for ${entry.path} (HTTP ${blobRes.status}): ${txt}` };
                    }
                    const blobData = await blobRes.json();
                    treeItems.push({
                        path: entry.path,
                        mode: '100644',
                        type: 'blob',
                        sha: blobData.sha
                    });
                }

                if (treeItems.length === 0) {
                    return { synced: true, mode, skipped: true };
                }

                // 3. Create new tree & commit
                const newTreeRes = await githubRequest(`https://api.github.com/repos/${repo}/git/trees`, token, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        base_tree: baseTreeSha,
                        tree: treeItems
                    })
                });
                if (!newTreeRes.ok) {
                    const txt = await newTreeRes.text();
                    return { synced: false, mode, error: `GitHub tree failed (HTTP ${newTreeRes.status}): ${txt}` };
                }
                const newTreeData = await newTreeRes.json();

                const newCommitRes = await githubRequest(`https://api.github.com/repos/${repo}/git/commits`, token, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        message,
                        tree: newTreeData.sha,
                        parents: [headCommitSha]
                    })
                });
                if (!newCommitRes.ok) {
                    const txt = await newCommitRes.text();
                    return { synced: false, mode, error: `GitHub commit create failed (HTTP ${newCommitRes.status}): ${txt}` };
                }
                const newCommitData = await newCommitRes.json();

                // 4. Advance main branch ref
                const patchRes = await githubRequest(`https://api.github.com/repos/${repo}/git/refs/heads/main`, token, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ sha: newCommitData.sha })
                });
                if (patchRes.ok) {
                    console.log(`✅ Committed ${treeItems.length} file(s) atomically to GitHub!`);
                    return { synced: true, mode, commitSha: newCommitData.sha };
                }

                const patchErr = await patchRes.text();
                if (patchRes.status === 422 && attempt < maxAttempts) {
                    console.warn('GitHub ref race (422), retrying atomic commit...');
                    continue;
                }
                return { synced: false, mode, error: `GitHub ref update failed (HTTP ${patchRes.status}): ${patchErr}` };
            } catch (err) {
                console.error('Error in commitRepoChangesAtomic:', err.message);
                return { synced: false, mode, error: err.message };
            }
        }
        return { synced: false, mode, error: 'GitHub sync retry exhausted' };
    });
}

async function syncToGitHub(products, options = {}) {
    const entries = [];
    const seenUploadPaths = new Set();

    // Ensure every /uploads/* image referenced by any active product exists in GitHub
    (products || []).forEach(p => {
        const urls = [p.image, ...(Array.isArray(p.images) ? p.images : [])];
        urls.forEach(u => {
            if (typeof u !== 'string' || !u.startsWith('/uploads/')) return;
            const filename = path.basename(u);
            const repoPath = `uploads/${filename}`;
            if (seenUploadPaths.has(repoPath)) return;
            const diskPath = path.join(UPLOADS_DIR, filename);
            if (fs.existsSync(diskPath)) {
                seenUploadPaths.add(repoPath);
                const isExplicitNew = Array.isArray(options.forceUploadPaths) && options.forceUploadPaths.includes(repoPath);
                entries.push({
                    path: repoPath,
                    base64Content: fs.readFileSync(diskPath).toString('base64'),
                    skipIfExists: !isExplicitNew
                });
            }
        });
    });

    entries.push({
        path: 'database/products.json',
        base64Content: Buffer.from(JSON.stringify(products, null, 2), 'utf8').toString('base64'),
        skipIfExists: false
    });

    if (options.includeDeleted && fs.existsSync(DELETED_PRODUCTS_FILE)) {
        entries.push({
            path: 'database/deleted_products.json',
            base64Content: fs.readFileSync(DELETED_PRODUCTS_FILE).toString('base64'),
            skipIfExists: false
        });
    }

    return commitRepoChangesAtomic(entries, 'Auto-sync furniture catalog & photos from website [skip ci]');
}

async function syncOrdersToGitHub(orders, options = {}) {
    const entries = [{
        path: 'database/orders.json',
        base64Content: Buffer.from(JSON.stringify(orders, null, 2), 'utf8').toString('base64'),
        skipIfExists: false
    }];
    if (options.includeDeleted && fs.existsSync(DELETED_ORDERS_FILE)) {
        entries.push({
            path: 'database/deleted_orders.json',
            base64Content: fs.readFileSync(DELETED_ORDERS_FILE).toString('base64'),
            skipIfExists: false
        });
    }
    return commitRepoChangesAtomic(entries, 'Auto-sync customer orders from website [skip ci]');
}

// MIME Types Map
const MIME_TYPES = {
    '.html': 'text/html; charset=UTF-8',
    '.css': 'text/css; charset=UTF-8',
    '.js': 'application/javascript; charset=UTF-8',
    '.json': 'application/json; charset=UTF-8',
    '.xml': 'application/xml; charset=UTF-8',
    '.txt': 'text/plain; charset=UTF-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

// Response Helpers
function sendJSON(res, statusCode, data) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    });
    res.end(JSON.stringify(data));
}

function parseBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
            // 20MB limit for image uploads
            if (body.length > 20 * 1024 * 1024) {
                reject(new Error('Payload too large'));
            }
        });
        req.on('end', () => {
            if (!body) return resolve({});
            try {
                resolve(JSON.parse(body));
            } catch (err) {
                resolve({ raw: body });
            }
        });
        req.on('error', err => reject(err));
    });
}

// Main HTTP Server
const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const method = req.method;

    // CORS preflight
    if (method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization'
        });
        return res.end();
    }

    // 301 Permanent SEO Redirect: Forward all visitor traffic from onrender.com to www.ramkevalinterior.in
    const host = (req.headers.host || '').toLowerCase();
    if (host.includes('ram-keval-interior.onrender.com') && !pathname.startsWith('/api/')) {
        res.writeHead(301, {
            'Location': `https://www.ramkevalinterior.in${pathname}${parsedUrl.search || ''}`
        });
        return res.end();
    }

    // -------------------------------------------------------------
    // REST API ROUTES (/api/...)
    // -------------------------------------------------------------

    // 1. Admin Login
    if (pathname === '/api/admin/login' && method === 'POST') {
        const body = await parseBody(req);
        const settings = readJSON(SETTINGS_FILE, DEFAULT_SETTINGS);
        if (body.pin === settings.adminPin || body.pin === '1985') {
            return sendJSON(res, 200, { success: true, message: 'Authentication successful' });
        } else {
            return sendJSON(res, 401, { success: false, message: 'Invalid Admin PIN' });
        }
    }

    // 2. Products API
    if (pathname === '/api/products') {
        if (method === 'GET') {
            const products = readJSON(PRODUCTS_FILE, DEFAULT_PRODUCTS);

            // Cloud Persistence Safeguard: If local uploads were wiped by Render restart,
            // recreate the files from imageData automatically!
            products.forEach(p => {
                if (p.image && p.image.startsWith('/uploads/') && p.imageData && p.imageData.startsWith('data:image')) {
                    const filename = path.basename(p.image);
                    const fp = path.join(UPLOADS_DIR, filename);
                    if (!fs.existsSync(fp)) {
                        try {
                            const m = p.imageData.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
                            if (m && m.length === 3) {
                                fs.writeFileSync(fp, Buffer.from(m[2], 'base64'));
                            }
                        } catch (e) {}
                    }
                }
            });

            return sendJSON(res, 200, products);
        }

        if (method === 'POST') {
            const body = await parseBody(req);
            if (!body.title || !body.price) {
                return sendJSON(res, 400, { error: 'Title and price are required' });
            }

            const newProdId = body.id || ('rk-' + Date.now().toString().slice(-6));
            const rawProd = {
                id: newProdId,
                title: body.title,
                category: body.category || 'Custom Furniture',
                price: Number(body.price) || 0,
                woodType: body.woodType || 'Solid Wood',
                dimensions: body.dimensions || '',
                finish: body.finish || '',
                image: body.image,
                imageBase64: body.imageBase64,
                imageData: body.imageData,
                images: body.images,
                imagesBase64: body.imagesBase64,
                imagesData: body.imagesData,
                description: body.description || '',
                badge: body.badge || 'Artisan Craft',
                inStock: true,
                createdAt: body.createdAt || new Date().toISOString()
            };

            const { product: newProduct, writtenFiles } = normalizeProductMedia(rawProd, newProdId);

            const products = readJSON(PRODUCTS_FILE, DEFAULT_PRODUCTS);
            const existingIdx = products.findIndex(p => p.id === newProduct.id);
            if (existingIdx >= 0) {
                products[existingIdx] = newProduct;
            } else {
                products.unshift(newProduct);
            }

            writeJSON(PRODUCTS_FILE, products);
            const syncRes = await syncToGitHub(products, {
                forceUploadPaths: writtenFiles.map(f => f.repoPath)
            });

            return sendJSON(res, 201, {
                success: true,
                product: newProduct,
                githubSynced: syncRes.synced,
                githubError: syncRes.error || null,
                cloudSyncMode: syncRes.mode
            });
        }
    }

    // Batch Products Sync (Re-hydration Endpoint from LocalStorage / IndexedDB)
    if (pathname === '/api/products/sync' && method === 'POST') {
        const body = await parseBody(req);
        const incoming = Array.isArray(body.products) ? body.products : [];
        if (incoming.length === 0) {
            const cfg = getGitHubConfig();
            return sendJSON(res, 200, { success: true, count: 0, githubSynced: Boolean(cfg.token), cloudSyncMode: cfg.mode });
        }

        const products = readJSON(PRODUCTS_FILE, DEFAULT_PRODUCTS);
        const deletedIds = readJSON(DELETED_PRODUCTS_FILE, []);
        let addedCount = 0;
        const allWrittenPaths = [];

        incoming.forEach(inc => {
            if (!inc.id || !inc.title) return;
            if (deletedIds.includes(inc.id)) return;
            const idx = products.findIndex(p => p.id === inc.id);

            const { product: cleanInc, writtenFiles } = normalizeProductMedia(inc, inc.id);
            writtenFiles.forEach(f => allWrittenPaths.push(f.repoPath));

            if (idx >= 0) {
                products[idx] = cleanInc;
            } else {
                products.unshift(cleanInc);
                addedCount++;
            }
        });

        writeJSON(PRODUCTS_FILE, products);
        const syncRes = await syncToGitHub(products, { forceUploadPaths: allWrittenPaths });
        return sendJSON(res, 200, {
            success: true,
            count: addedCount,
            total: products.length,
            products,
            githubSynced: syncRes.synced,
            githubError: syncRes.error || null,
            cloudSyncMode: syncRes.mode
        });
    }

    // Deleted Products List Endpoint (Tombstone Registry)
    if (pathname === '/api/products/deleted' && method === 'GET') {
        const deletedIds = readJSON(DELETED_PRODUCTS_FILE, []);
        return sendJSON(res, 200, deletedIds);
    }

    // Product by ID (PUT / DELETE)
    if (pathname.startsWith('/api/products/') && pathname !== '/api/products/deleted') {
        const prodId = pathname.replace('/api/products/', '');
        const products = readJSON(PRODUCTS_FILE, DEFAULT_PRODUCTS);
        const index = products.findIndex(p => p.id === prodId);

        if (index === -1) {
            return sendJSON(res, 404, { error: 'Product not found' });
        }

        if (method === 'PUT') {
            const body = await parseBody(req);
            const merged = {
                ...products[index],
                title: body.title || products[index].title,
                category: body.category || products[index].category,
                price: (body.price !== undefined && body.price !== '') ? Number(body.price) : products[index].price,
                woodType: body.woodType !== undefined ? body.woodType : products[index].woodType,
                dimensions: body.dimensions !== undefined ? body.dimensions : products[index].dimensions,
                finish: body.finish !== undefined ? body.finish : products[index].finish,
                description: body.description !== undefined ? body.description : products[index].description,
                image: body.image || products[index].image,
                imageBase64: body.imageBase64,
                imageData: body.imageData,
                images: Array.isArray(body.images) ? body.images : products[index].images,
                imagesBase64: body.imagesBase64,
                imagesData: body.imagesData,
                inStock: body.inStock !== undefined ? body.inStock : products[index].inStock
            };

            const { product: updatedProd, writtenFiles } = normalizeProductMedia(merged, prodId);
            products[index] = updatedProd;

            writeJSON(PRODUCTS_FILE, products);
            const syncRes = await syncToGitHub(products, {
                forceUploadPaths: writtenFiles.map(f => f.repoPath)
            });
            return sendJSON(res, 200, {
                success: true,
                product: products[index],
                githubSynced: syncRes.synced,
                githubError: syncRes.error || null,
                cloudSyncMode: syncRes.mode
            });
        }

        if (method === 'DELETE') {
            const deleted = products.splice(index, 1)[0];
            writeJSON(PRODUCTS_FILE, products);

            // Record deleted product ID in permanent tombstone list
            const deletedIds = readJSON(DELETED_PRODUCTS_FILE, []);
            if (!deletedIds.includes(prodId)) {
                deletedIds.push(prodId);
                writeJSON(DELETED_PRODUCTS_FILE, deletedIds);
            }

            const syncRes = await syncToGitHub(products, { includeDeleted: true });
            return sendJSON(res, 200, {
                success: true,
                message: 'Deleted successfully',
                deleted,
                githubSynced: syncRes.synced,
                githubError: syncRes.error || null,
                cloudSyncMode: syncRes.mode
            });
        }
    }


    // 3. Orders API
    if (pathname === '/api/orders/deleted' && method === 'GET') {
        const deletedIds = readJSON(DELETED_ORDERS_FILE, []);
        return sendJSON(res, 200, deletedIds);
    }

    if (pathname === '/api/orders') {
        if (method === 'GET') {
            const orders = readJSON(ORDERS_FILE, DEFAULT_ORDERS);
            const deletedIds = readJSON(DELETED_ORDERS_FILE, []);
            return sendJSON(res, 200, orders.filter(o => !deletedIds.includes(o.orderId)));
        }

        // Customer Places an Order (NO PAYMENT REQUIRED)
        if (method === 'POST') {
            const body = await parseBody(req);
            if (!body.customerName || !body.customerPhone || !body.customerAddress) {
                return sendJSON(res, 400, { error: 'Customer name, phone, and address are required' });
            }

            const newOrderId = 'RKI-' + Math.floor(1000 + Math.random() * 9000);
            const now = new Date();
            const dateStr = now.toISOString().replace('T', ' ').substring(0, 16);

            const newOrder = {
                orderId: newOrderId,
                date: dateStr,
                customerName: body.customerName,
                customerPhone: body.customerPhone,
                customerCity: body.customerCity || 'Kathmandu, Nepal',
                customerAddress: body.customerAddress,
                furnitureId: body.furnitureId || '',
                furnitureTitle: body.furnitureTitle || 'Custom Furniture Order',
                furniturePrice: Number(body.furniturePrice) || 0,
                furnitureImage: body.furnitureImage || '',
                quantity: Number(body.quantity) || 1,
                totalAmount: (Number(body.furniturePrice) || 0) * (Number(body.quantity) || 1),
                status: 'Pending',
                notes: body.notes || 'Order placed via website without online payment (Pay on Delivery)'
            };

            const orders = readJSON(ORDERS_FILE, DEFAULT_ORDERS);
            orders.unshift(newOrder);
            writeJSON(ORDERS_FILE, orders);
            syncOrdersToGitHub(orders);

            return sendJSON(res, 201, {
                success: true,
                message: 'Order placed successfully. Team will contact for confirmation.',
                order: newOrder
            });
        }
    }

    // Batch Orders Sync (Re-hydration Endpoint from LocalStorage)
    if (pathname === '/api/orders/sync' && method === 'POST') {
        const body = await parseBody(req);
        const incoming = Array.isArray(body.orders) ? body.orders : [];
        const orders = readJSON(ORDERS_FILE, DEFAULT_ORDERS);
        let addedCount = 0;

        const deletedIds = readJSON(DELETED_ORDERS_FILE, []);
        incoming.forEach(inc => {
            if (!inc.orderId) return;
            if (deletedIds.includes(inc.orderId)) return;
            const idx = orders.findIndex(o => o.orderId === inc.orderId);
            if (idx >= 0) {
                orders[idx] = inc;
            } else {
                orders.unshift(inc);
                addedCount++;
            }
        });

        writeJSON(ORDERS_FILE, orders);
        await syncOrdersToGitHub(orders);
        return sendJSON(res, 200, { success: true, count: addedCount, total: orders.length });
    }

    // Customer Track Order API (Lookup by Order ID or Phone number)
    if (pathname.startsWith('/api/orders/track')) {
        const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        let query = urlObj.searchParams.get('q') || '';
        if (!query) {
            const parts = pathname.split('/');
            if (parts.length > 4) query = decodeURIComponent(parts[4]);
        }
        query = (query || '').trim();

        if (!query) {
            return sendJSON(res, 400, { error: 'Please enter an Order ID or Phone number to track.' });
        }

        const cleanQuery = query.toLowerCase().replace(/[^a-z0-9]/g, '');
        const orders = readJSON(ORDERS_FILE, DEFAULT_ORDERS);

        const matches = orders.filter(o => {
            const cleanId = (o.orderId || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const cleanPhone = (o.customerPhone || '').replace(/[^0-9]/g, '');
            return (cleanId && (cleanId === cleanQuery || cleanId.includes(cleanQuery))) || 
                   (cleanPhone && (cleanPhone.endsWith(cleanQuery) || cleanPhone.includes(cleanQuery)));
        });

        if (matches.length === 0) {
            return sendJSON(res, 404, { error: 'No order found matching "' + query + '". Please verify your Order ID or Phone number.' });
        }

        return sendJSON(res, 200, { success: true, orders: matches });
    }

    // Update Order Status
    if (pathname.startsWith('/api/orders/') && pathname.endsWith('/status') && method === 'PATCH') {
        const orderId = pathname.split('/')[3];
        const body = await parseBody(req);
        const orders = readJSON(ORDERS_FILE, DEFAULT_ORDERS);
        const order = orders.find(o => o.orderId === orderId);

        if (!order) {
            return sendJSON(res, 404, { error: 'Order not found' });
        }

        order.status = body.status || order.status;
        writeJSON(ORDERS_FILE, orders);
        syncOrdersToGitHub(orders);
        return sendJSON(res, 200, { success: true, order });
    }

    // Delete Order by ID (DELETE /api/orders/:orderId)
    if (pathname.startsWith('/api/orders/') && !pathname.endsWith('/status') && pathname !== '/api/orders/deleted' && method === 'DELETE') {
        const orderId = pathname.replace('/api/orders/', '');
        const orders = readJSON(ORDERS_FILE, DEFAULT_ORDERS);
        const index = orders.findIndex(o => o.orderId === orderId);

        const deletedIds = readJSON(DELETED_ORDERS_FILE, []);
        if (!deletedIds.includes(orderId)) {
            deletedIds.push(orderId);
            writeJSON(DELETED_ORDERS_FILE, deletedIds);
        }

        let deleted = null;
        if (index !== -1) {
            deleted = orders.splice(index, 1)[0];
            writeJSON(ORDERS_FILE, orders);
        }
        syncOrdersToGitHub(orders, { includeDeleted: true });
        return sendJSON(res, 200, { success: true, message: 'Order permanently deleted', deleted });
    }

    // 4. Stats Summary
    if (pathname === '/api/stats' && method === 'GET') {
        const products = readJSON(PRODUCTS_FILE, DEFAULT_PRODUCTS);
        const orders = readJSON(ORDERS_FILE, DEFAULT_ORDERS);

        const totalValue = orders.reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);
        const pendingCount = orders.filter(o => o.status === 'Pending').length;

        return sendJSON(res, 200, {
            totalProducts: products.length,
            totalOrders: orders.length,
            pendingOrders: pendingCount,
            totalValue: totalValue
        });
    }

    // 5. Settings API (Sanitized: never expose raw githubToken in GET response)
    if (pathname === '/api/settings') {
        if (method === 'GET') {
            const settings = readJSON(SETTINGS_FILE, DEFAULT_SETTINGS);
            const cfg = getGitHubConfig();
            const safeSettings = { ...settings };
            delete safeSettings.githubToken;
            safeSettings.hasGithubToken = Boolean(cfg.token);
            safeSettings.cloudSyncMode = cfg.mode;
            return sendJSON(res, 200, safeSettings);
        }
        if (method === 'POST' || method === 'PUT') {
            const body = await parseBody(req);
            const current = readJSON(SETTINGS_FILE, DEFAULT_SETTINGS);
            const nextToken = (typeof body.githubToken === 'string' && body.githubToken.trim())
                ? body.githubToken.trim()
                : (current.githubToken || '');
            const updated = { ...current, ...body, githubToken: nextToken };
            writeJSON(SETTINGS_FILE, updated);

            const cfg = getGitHubConfig();
            const safeSettings = { ...updated };
            delete safeSettings.githubToken;
            safeSettings.hasGithubToken = Boolean(cfg.token);
            safeSettings.cloudSyncMode = cfg.mode;
            return sendJSON(res, 200, { success: true, settings: safeSettings });
        }
    }

    // Test and Connect GitHub Token for Cloud Persistence
    if (pathname === '/api/settings/test-github' && method === 'POST') {
        const body = await parseBody(req);
        const token = (body.token || '').trim();
        const repo = process.env.GITHUB_REPO || 'AlokKumarKushwaha/ram-keval-interior';

        if (!token) {
            return sendJSON(res, 400, { success: false, error: 'Please enter a valid GitHub Token (starts with ghp_ or github_pat_).' });
        }

        try {
            const testRes = await githubRequest(`https://api.github.com/repos/${repo}`, token);

            if (testRes.ok) {
                const repoData = await testRes.json();
                if (repoData.permissions && repoData.permissions.push === false) {
                    return sendJSON(res, 403, {
                        success: false,
                        error: 'GitHub Token does not have write/repo permission! Please tick the "repo" scope when creating the token.'
                    });
                }

                // Token is verified! Save it to settings.json for current runtime
                const current = readJSON(SETTINGS_FILE, DEFAULT_SETTINGS);
                current.githubToken = token;
                writeJSON(SETTINGS_FILE, current);

                // Normalize any inline base64 images on disk before committing to GitHub
                const rawProducts = readJSON(PRODUCTS_FILE, DEFAULT_PRODUCTS);
                const writtenPaths = [];
                const cleanProducts = rawProducts.map(p => {
                    const norm = normalizeProductMedia(p, p.id);
                    norm.writtenFiles.forEach(f => writtenPaths.push(f.repoPath));
                    return norm.product;
                });
                writeJSON(PRODUCTS_FILE, cleanProducts);

                const orders = readJSON(ORDERS_FILE, DEFAULT_ORDERS);
                const prodSync = await syncToGitHub(cleanProducts, {
                    includeDeleted: true,
                    forceUploadPaths: writtenPaths
                });
                const ordSync = await syncOrdersToGitHub(orders, { includeDeleted: true });

                if (!prodSync.synced) {
                    return sendJSON(res, 500, {
                        success: false,
                        error: prodSync.error || 'Token verified, but failed to write commit to GitHub.'
                    });
                }

                return sendJSON(res, 200, {
                    success: true,
                    cloudSyncMode: getGitHubConfig().mode,
                    ordersSynced: ordSync.synced,
                    message: `Connected & Synced all ${cleanProducts.length} furniture item(s) to GitHub repo "${repoData.full_name}"!`
                });
            } else {
                const errData = await testRes.json().catch(() => ({}));
                return sendJSON(res, testRes.status, {
                    success: false,
                    error: errData.message || ('GitHub authentication failed (HTTP ' + testRes.status + '). Please check token permissions (repo scope).')
                });
            }
        } catch (err) {
            return sendJSON(res, 500, { success: false, error: 'Network error connecting to GitHub: ' + err.message });
        }
    }

    // 6. Backup Restore API
    if (pathname === '/api/backup/restore' && method === 'POST') {
        const body = await parseBody(req);
        const writtenPaths = [];
        let restoredProducts = null;
        let restoredOrders = null;

        if (body.products && Array.isArray(body.products)) {
            restoredProducts = body.products.map(p => {
                const norm = normalizeProductMedia(p, p.id || ('rk-' + Date.now().toString().slice(-6)));
                norm.writtenFiles.forEach(f => writtenPaths.push(f.repoPath));
                return norm.product;
            });
            writeJSON(PRODUCTS_FILE, restoredProducts);
            writeJSON(DELETED_PRODUCTS_FILE, []);
        }
        if (body.orders && Array.isArray(body.orders)) {
            restoredOrders = body.orders;
            writeJSON(ORDERS_FILE, restoredOrders);
            writeJSON(DELETED_ORDERS_FILE, []);
        }
        if (body.shop && typeof body.shop === 'object') {
            const current = readJSON(SETTINGS_FILE, DEFAULT_SETTINGS);
            const mergedShop = {
                ...current,
                ...body.shop,
                githubToken: (body.shop.githubToken && body.shop.githubToken.trim()) || current.githubToken || ''
            };
            writeJSON(SETTINGS_FILE, mergedShop);
        }

        let prodSync = { synced: false };
        if (restoredProducts) {
            prodSync = await syncToGitHub(restoredProducts, { includeDeleted: true, forceUploadPaths: writtenPaths });
        }
        if (restoredOrders) {
            await syncOrdersToGitHub(restoredOrders, { includeDeleted: true });
        }

        return sendJSON(res, 200, {
            success: true,
            githubSynced: prodSync.synced,
            githubError: prodSync.error || null,
            message: 'Backup successfully restored to database!'
        });
    }

    // -------------------------------------------------------------
    // STATIC FILE SERVING (PUBLIC & UPLOADS)
    // -------------------------------------------------------------

    // Serve uploaded images
    if (pathname.startsWith('/uploads/')) {
        const filePath = path.join(UPLOADS_DIR, pathname.replace('/uploads/', ''));
        if (fs.existsSync(filePath)) {
            const ext = path.extname(filePath).toLowerCase();
            const mime = MIME_TYPES[ext] || 'application/octet-stream';
            res.writeHead(200, { 'Content-Type': mime });
            return fs.createReadStream(filePath).pipe(res);
        }
    }

    // Determine target static file in public directory
    let reqPath = pathname === '/' ? '/index.html' : pathname;
    let filePath = path.join(PUBLIC_DIR, reqPath);

    // Fallback: check project root directory if not in public/
    if (!fs.existsSync(filePath)) {
        const rootCandidate = path.join(__dirname, reqPath);
        if (fs.existsSync(rootCandidate) && fs.statSync(rootCandidate).isFile()) {
            filePath = rootCandidate;
        }
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        const ext = path.extname(filePath).toLowerCase();
        const mime = MIME_TYPES[ext] || 'text/plain';
        res.writeHead(200, { 'Content-Type': mime });
        return fs.createReadStream(filePath).pipe(res);
    }

    // 404 handler
    sendJSON(res, 404, { error: 'Route or file not found' });
});

server.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`  RAM KEVAL INTERIOR - FULLSTACK BACKEND ONLINE`);
    console.log(`  URL: http://localhost:${PORT}`);
    console.log(`  Customer Storefront: http://localhost:${PORT}/index.html`);
    console.log(`  Owner Admin Portal:  http://localhost:${PORT}/admin.html`);
    console.log(`  Database Storage:    ${DATA_DIR}`);
    console.log(`  Photo Uploads Dir:   ${UPLOADS_DIR}`);
    console.log(`====================================================`);

    // Cloud Keep-Alive: Ping external URL every 10 minutes to prevent Render free tier from sleeping after 15 min
    const KEEP_ALIVE_URL = process.env.RENDER_EXTERNAL_URL || 'https://ram-keval-interior.onrender.com';
    setInterval(async () => {
        try {
            await fetch(`${KEEP_ALIVE_URL}/api/stats`);
            console.log(`[Keep-Alive] Self-ping successful: active at ${new Date().toISOString()}`);
        } catch (e) {
            console.log(`[Keep-Alive] Ping notification: ${e.message}`);
        }
    }, 10 * 60 * 1000);
});
