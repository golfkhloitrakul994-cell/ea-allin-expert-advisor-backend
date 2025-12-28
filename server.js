const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const fetch = require('node-fetch');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// ====== Telegram Configuration ======
const TELEGRAM_BOT_TOKEN = '8217571004:AAG_Vmx9FGQqHfOUPGFK40Of3bYwnYJayas';
const CHAT_ID_REPORT = '-5099731625';       // กลุ่ม EA Performance Report
const CHAT_ID_PERMISSION = '-1003583380926'; // กลุ่ม EA Permission Center

// ====== Data Storage (In-Memory) ======
// แยกข้อมูลตาม EA Type
const accountsData = {
    'city-market': [],
    'city-gold': []
};

// ====== Helper Functions ======

// ฟังก์ชันส่ง Telegram
async function sendTelegram(chatId, message) {
    try {
        const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: chatId,
                text: message,
                parse_mode: 'HTML'
            })
        });
        
        const data = await response.json();
        console.log('Telegram sent:', data.ok);
        return data.ok;
    } catch(error) {
        console.error('Telegram error:', error);
        return false;
    }
}

// ฟังก์ชันแจ้งเตือนขออนุมัติ
async function notifyNewRequest(account, eaType) {
    const eaName = eaType === 'city-market' ? 'City Market Buy+Sell AUTIO' : 'City Gold Killer';
    const emoji = eaType === 'city-market' ? '⚡' : '💰';
    
    const message = `
🔔 <b>มีคำขออนุมัติใหม่!</b>
${emoji} <b>${eaName}</b>

━━━━━━━━━━━━━━━━━━━
👤 <b>ข้อมูลบัญชี</b>

📝 ชื่อ: ${account.accountName}
🔢 Account: ${account.accountNumber}
🏦 Broker: ${account.broker}
💵 Balance: $${account.balance.toLocaleString()}

━━━━━━━━━━━━━━━━━━━
📋 <b>เหตุผล:</b>
${account.reason || 'ไม่ระบุ'}

━━━━━━━━━━━━━━━━━━━
⏰ เวลาที่ขอ: ${new Date().toLocaleString('th-TH')}

⚠️ <i>กรุณาตรวจสอบและอนุมัติผ่านระบบ</i>
    `.trim();
    
    await sendTelegram(CHAT_ID_PERMISSION, message);
}

// ====== API Routes ======

// 1. Health Check
app.get('/', (req, res) => {
    res.json({
        status: 'running',
        message: 'EA Cloud Manager Backend API',
        version: '1.0.0',
        timestamp: new Date().toISOString()
    });
});

// 2. รับข้อมูลจาก MT5 EA (อัพเดทข้อมูลบัญชี)
app.post('/api/update-account', async (req, res) => {
    try {
        const {
            eaType,          // 'city-market' หรือ 'city-gold'
            accountKey,
            accountName,
            accountNumber,
            accountType,
            broker,
            balance,
            equity,
            totalPL,
            dailyProfit,
            dailyLoss,
            dailyLot,
            maxDrawdown,
            totalOrders,
            status,
            enabled,
            reason
        } = req.body;
        
        // Validate EA Type
        if (!eaType || !['city-market', 'city-gold'].includes(eaType)) {
            return res.status(400).json({ 
                success: false, 
                error: 'Invalid EA Type' 
            });
        }
        
        // หาบัญชีที่มีอยู่
        let account = accountsData[eaType].find(a => a.accountKey === accountKey);
        
        if (account) {
            // อัพเดทข้อมูลที่มีอยู่
            Object.assign(account, {
                accountName,
                accountNumber,
                accountType,
                broker,
                balance: parseFloat(balance),
                equity: parseFloat(equity),
                totalPL: parseFloat(totalPL),
                dailyProfit: parseFloat(dailyProfit || 0),
                dailyLoss: parseFloat(dailyLoss || 0),
                dailyLot: parseFloat(dailyLot || 0),
                maxDrawdown: parseFloat(maxDrawdown || 0),
                totalOrders: parseInt(totalOrders || 0),
                lastUpdate: new Date().toISOString()
            });
            
            console.log(`✅ Updated account: ${accountKey} (${eaType})`);
        } else {
            // เพิ่มบัญชีใหม่
            const newAccount = {
                id: Date.now().toString(),
                accountKey,
                accountName,
                accountNumber,
                accountType,
                broker,
                balance: parseFloat(balance),
                equity: parseFloat(equity),
                totalPL: parseFloat(totalPL),
                dailyProfit: parseFloat(dailyProfit || 0),
                dailyLoss: parseFloat(dailyLoss || 0),
                dailyLot: parseFloat(dailyLot || 0),
                maxDrawdown: parseFloat(maxDrawdown || 0),
                totalOrders: parseInt(totalOrders || 0),
                status: status || 'pending',
                enabled: enabled || false,
                reason: reason || '',
                createdAt: new Date().toISOString(),
                lastUpdate: new Date().toISOString()
            };
            
            accountsData[eaType].push(newAccount);
            
            console.log(`✅ New account added: ${accountKey} (${eaType})`);
            
            // ถ้าเป็นบัญชีใหม่ที่รอการอนุมัติ ส่ง Telegram
            if (newAccount.status === 'pending') {
                await notifyNewRequest(newAccount, eaType);
            }
        }
        
        res.json({ 
            success: true, 
            message: 'Account updated successfully',
            eaType,
            accountKey
        });
        
    } catch (error) {
        console.error('Update account error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// 3. ดึงข้อมูลบัญชีทั้งหมดของ EA
app.get('/api/accounts/:eaType', (req, res) => {
    try {
        const { eaType } = req.params;
        
        // Validate EA Type
        if (!['city-market', 'city-gold'].includes(eaType)) {
            return res.status(400).json({ 
                success: false, 
                error: 'Invalid EA Type' 
            });
        }
        
        const accounts = accountsData[eaType] || [];
        
        res.json({
            success: true,
            eaType,
            count: accounts.length,
            accounts
        });
        
    } catch (error) {
        console.error('Get accounts error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// 4. อนุมัติบัญชี
app.post('/api/approve-account', async (req, res) => {
    try {
        const { eaType, accountKey } = req.body;
        
        const account = accountsData[eaType].find(a => a.accountKey === accountKey);
        
        if (!account) {
            return res.status(404).json({ 
                success: false, 
                error: 'Account not found' 
            });
        }
        
        account.status = 'approved';
        account.approvedAt = new Date().toISOString();
        
        // ส่ง Telegram แจ้งเตือน
        const eaName = eaType === 'city-market' ? 'City Market Buy+Sell AUTIO' : 'City Gold Killer';
        const emoji = eaType === 'city-market' ? '⚡' : '💰';
        
        const message = `
✅ <b>สถานะคำขออนุมัติอัพเดท</b>
${emoji} <b>${eaName}</b>

━━━━━━━━━━━━━━━━━━━
👤 <b>บัญชี:</b> ${account.accountName}
🔢 <b>Account:</b> ${account.accountNumber}

📊 <b>สถานะ:</b> ✅ อนุมัติ

━━━━━━━━━━━━━━━━━━━
⏰ ${new Date().toLocaleString('th-TH')}
        `.trim();
        
        await sendTelegram(CHAT_ID_PERMISSION, message);
        
        console.log(`✅ Approved: ${accountKey} (${eaType})`);
        
        res.json({ 
            success: true, 
            message: 'Account approved',
            account
        });
        
    } catch (error) {
        console.error('Approve account error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// 5. ปฏิเสธบัญชี
app.post('/api/reject-account', async (req, res) => {
    try {
        const { eaType, accountKey } = req.body;
        
        const account = accountsData[eaType].find(a => a.accountKey === accountKey);
        
        if (!account) {
            return res.status(404).json({ 
                success: false, 
                error: 'Account not found' 
            });
        }
        
        account.status = 'rejected';
        account.rejectedAt = new Date().toISOString();
        
        // ส่ง Telegram แจ้งเตือน
        const eaName = eaType === 'city-market' ? 'City Market Buy+Sell AUTIO' : 'City Gold Killer';
        const emoji = eaType === 'city-market' ? '⚡' : '💰';
        
        const message = `
❌ <b>สถานะคำขออนุมัติอัพเดท</b>
${emoji} <b>${eaName}</b>

━━━━━━━━━━━━━━━━━━━
👤 <b>บัญชี:</b> ${account.accountName}
🔢 <b>Account:</b> ${account.accountNumber}

📊 <b>สถานะ:</b> ❌ ปฏิเสธ

━━━━━━━━━━━━━━━━━━━
⏰ ${new Date().toLocaleString('th-TH')}
        `.trim();
        
        await sendTelegram(CHAT_ID_PERMISSION, message);
        
        console.log(`❌ Rejected: ${accountKey} (${eaType})`);
        
        res.json({ 
            success: true, 
            message: 'Account rejected',
            account
        });
        
    } catch (error) {
        console.error('Reject account error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// 6. เปิด/ปิด EA
app.post('/api/toggle-ea', (req, res) => {
    try {
        const { eaType, accountKey, enabled } = req.body;
        
        const account = accountsData[eaType].find(a => a.accountKey === accountKey);
        
        if (!account) {
            return res.status(404).json({ 
                success: false, 
                error: 'Account not found' 
            });
        }
        
        account.enabled = enabled;
        
        console.log(`🔄 Toggle EA: ${accountKey} (${eaType}) -> ${enabled ? 'ON' : 'OFF'}`);
        
        res.json({ 
            success: true, 
            message: `EA ${enabled ? 'enabled' : 'disabled'}`,
            account
        });
        
    } catch (error) {
        console.error('Toggle EA error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// 7. สถิติรวม
app.get('/api/stats/:eaType', (req, res) => {
    try {
        const { eaType } = req.params;
        const accounts = accountsData[eaType] || [];
        
        const stats = {
            total: accounts.length,
            pending: accounts.filter(a => a.status === 'pending').length,
            approved: accounts.filter(a => a.status === 'approved').length,
            rejected: accounts.filter(a => a.status === 'rejected').length,
            enabled: accounts.filter(a => a.enabled).length,
            totalBalance: accounts.reduce((sum, a) => sum + (a.balance || 0), 0),
            totalEquity: accounts.reduce((sum, a) => sum + (a.equity || 0), 0),
            totalPL: accounts.reduce((sum, a) => sum + (a.totalPL || 0), 0)
        };
        
        res.json({
            success: true,
            eaType,
            stats
        });
        
    } catch (error) {
        console.error('Get stats error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// 8. ส่งรายงานประจำวัน
app.post('/api/send-daily-report', async (req, res) => {
    try {
        const { eaType } = req.body;
        
        const accounts = accountsData[eaType] || [];
        const activeAccounts = accounts.filter(a => a.status === 'approved' && a.enabled);
        
        let totalProfit = 0;
        let totalLoss = 0;
        let totalLot = 0;
        let totalOrders = 0;
        
        activeAccounts.forEach(acc => {
            totalProfit += acc.dailyProfit || 0;
            totalLoss += acc.dailyLoss || 0;
            totalLot += acc.dailyLot || 0;
            totalOrders += acc.totalOrders || 0;
        });
        
        const netProfit = totalProfit - totalLoss;
        const emoji = netProfit >= 0 ? '🟢' : '🔴';
        const eaName = eaType === 'city-market' ? 'City Market Buy+Sell AUTIO' : 'City Gold Killer';
        const emojiEA = eaType === 'city-market' ? '⚡' : '💰';
        
        const message = `
📊 <b>EA Performance Report</b>
${emojiEA} <b>${eaName}</b>

📅 วันที่: ${new Date().toLocaleDateString('th-TH')}
⏰ เวลา: ${new Date().toLocaleTimeString('th-TH')}

━━━━━━━━━━━━━━━━━━━
💼 <b>สรุปผลการเทรด</b>

🔢 บัญชีที่เปิดใช้งาน: ${activeAccounts.length}
📈 ออเดอร์ทั้งหมด: ${totalOrders}
📊 Lot รวม: ${totalLot.toFixed(2)}

━━━━━━━━━━━━━━━━━━━
💰 <b>สรุปกำไร/ขาดทุน</b>

✅ กำไร: $${totalProfit.toFixed(2)}
❌ ขาดทุน: $${totalLoss.toFixed(2)}

${emoji} <b>กำไรสุทธิ: $${netProfit.toFixed(2)}</b>

━━━━━━━━━━━━━━━━━━━
🤖 <i>Auto-generated by EA Cloud Manager</i>
        `.trim();
        
        const sent = await sendTelegram(CHAT_ID_REPORT, message);
        
        res.json({ 
            success: sent, 
            message: sent ? 'Report sent' : 'Failed to send report'
        });
        
    } catch (error) {
        console.error('Send report error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// Start Server
app.listen(PORT, () => {
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('🚀 EA Cloud Manager Backend API');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`📡 Server running on port ${PORT}`);
    console.log(`🌐 URL: http://localhost:${PORT}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('📊 Available Endpoints:');
    console.log('  GET  /');
    console.log('  POST /api/update-account');
    console.log('  GET  /api/accounts/:eaType');
    console.log('  POST /api/approve-account');
    console.log('  POST /api/reject-account');
    console.log('  POST /api/toggle-ea');
    console.log('  GET  /api/stats/:eaType');
    console.log('  POST /api/send-daily-report');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
});
