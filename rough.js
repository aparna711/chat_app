//For registering user
const bcrypt = require('bcrypt'); // or 'bcryptjs'

const testLogin = async () => {
    const password = "mysecretpassword";
    const hash = await bcrypt.hash(password, 10); // Hashing
    
    const isMatch = await bcrypt.compare(password, hash); // Comparison
    console.log("Password Match:", isMatch); 
};

testLogin();

//For login.js
/* You need 2 functions - login() and register() */
//login.js
import 'dotenv/config'; // Correct way to load dotenv in ES Modules
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { 
    connectToDatabase, 
    saveMessage, 
    getMessages, 
    updateUserOnlineStatus, 
    removeUserBySocketId, 
    getUsersInRoom, 
    getAllActiveRooms,
    createRoom,
    getUserById,
    updateUserProfile,
    getOnlineUsers,
    getUserStats,
    createUser,
    login // Imported our new login function
} from './mongo.js';

const app = express();
const httpServer = createServer(app);
const PORT = process.env.PORT || 3500;

const io = new Server(httpServer, {
    cors: {
        origin: "http://localhost", 
        credentials: true,
        methods: ["GET", "POST"]
    }
});

app.use(cors());
app.use(express.json());

// --- Socket Logic ---
const authenticateSocket = (socket, next) => {
    const { userId, username } = socket.handshake.auth;
    if (!userId || !username) return next(new Error('Authentication required'));
    socket.userId = userId.toString();
    socket.username = username;
    next();
};

io.use(authenticateSocket);

io.on('connection', async (socket) => {
    try {
        await updateUserOnlineStatus(socket.userId, socket.id, true);
        
        // Initial data push
        socket.emit('onlineUsers', { users: await getOnlineUsers() });
        socket.emit('stats', await getUserStats());
        const rooms = await getAllActiveRooms();
        socket.emit('roomList', { rooms });

        socket.on('joinRoom', async ({ room }) => {
            if (socket.room) socket.leave(socket.room);
            socket.room = room;
            socket.join(room);
            await createRoom(room);
            await updateUserOnlineStatus(socket.userId, socket.id, true, room);
            
            const messages = await getMessages(room);
            socket.emit('chatHistory', messages);
            io.to(room).emit('userList', { users: await getUsersInRoom(room) });
        });

        socket.on('message', async (data) => {
            if (!socket.room) return;
            const msg = { userId: socket.userId, username: socket.username, room: socket.room, text: data.text };
            await saveMessage(msg);
            io.to(socket.room).emit('message', { ...msg, time: new Date().toLocaleTimeString() });
        });

        socket.on('disconnect', async () => {
            await removeUserBySocketId(socket.id);
            if (socket.room) {
                io.to(socket.room).emit('userList', { users: await getUsersInRoom(socket.room) });
            }
            io.emit('roomList', { rooms: await getAllActiveRooms() });
        });
    } catch (err) { console.error(err); }
});

// --- API Routes ---

app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    const user = await login(email, password);
    if (user) {
        res.json({ success: true, user });
    } else {
        res.status(401).json({ success: false, message: "Invalid Credentials" });
    }
});

app.post('/api/users/sync', async (req, res) => {
    try {
        const { userId, username, email } = req.body;
        let user = await getUserById(userId.toString());
        if (!user) {
            await createUser({ userId: userId.toString(), username, email, isOnline: false });
        }
        res.json({ success: true });
    } catch (error) { res.status(500).json({ error: error.message }); }
});

httpServer.listen(PORT, () => console.log(`Server running on port ${PORT}`));

//mongo.js
import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';
import bcrypt from 'bcrypt'; // Ensure this is installed

dotenv.config();

const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017';
const client = new MongoClient(uri);

let db;

export async function connectToDatabase() {
    if (!db) {
        try {
            await client.connect();
            db = client.db('chat_app');
            console.log('Connected to MongoDB');
            
            // Create indexes
            await db.collection('messages').createIndex({ room: 1, timestamp: -1 });
            await db.collection('rooms').createIndex({ name: 1 }, { unique: true });
            await db.collection('users').createIndex({ socketId: 1 });
            await db.collection('users').createIndex({ userId: 1 }, { unique: true });
        } catch (error) {
            console.error('MongoDB connection error:', error);
            throw error;
        }
    }
    return db;
}

// --- User Functions ---

export async function createUser(userData) {
    const db = await connectToDatabase();
    return await db.collection('users').insertOne(userData);
}

export async function getUserById(userId) {
    const db = await connectToDatabase();
    return await db.collection('users').findOne({ userId: userId });
}

export async function login(email, password) {
    const db = await connectToDatabase();
    try {
        const user = await db.collection('users').findOne({ email: email });
        if (user) {
            const match = await bcrypt.compare(password, user.password);
            if (match) {
                const { password, ...userWithoutPassword } = user;
                return userWithoutPassword;
            }
        }
        return false;
    } catch (error) {
        return false;
    }
}

export async function updateUserOnlineStatus(userId, socketId, isOnline, room = null) {
    const db = await connectToDatabase();
    return await db.collection('users').updateOne(
        { userId: userId },
        { $set: { socketId, isOnline, room, lastSeen: new Date() } }
    );
}

export async function removeUserBySocketId(socketId) {
    const db = await connectToDatabase();
    return await db.collection('users').updateOne(
        { socketId },
        { $set: { isOnline: false, socketId: null, lastSeen: new Date() } }
    );
}

export async function getOnlineUsers() {
    const db = await connectToDatabase();
    return await db.collection('users').find({ isOnline: true }).toArray();
}

// --- Room & Message Functions ---

export async function saveMessage(message) {
    const db = await connectToDatabase();
    return await db.collection('messages').insertOne({
        ...message,
        timestamp: new Date()
    });
}

export async function getMessages(room, limit = 50) {
    const db = await connectToDatabase();
    const messages = await db.collection('messages')
        .find({ room })
        .sort({ timestamp: -1 })
        .limit(limit)
        .toArray();
    return messages.reverse();
}

export async function getUsersInRoom(room) {
    const db = await connectToDatabase();
    return await db.collection('users')
        .find({ room, isOnline: true })
        .project({ _id: 0, userId: 1, username: 1 })
        .toArray();
}

export async function getAllActiveRooms() {
    const db = await connectToDatabase();
    const rooms = await db.collection('users').distinct('room', { isOnline: true, room: { $ne: null } });
    
    return await Promise.all(rooms.map(async (roomName) => {
        const userCount = await db.collection('users').countDocuments({ room: roomName, isOnline: true });
        return { name: roomName, userCount };
    }));
}

export async function createRoom(roomName) {
    const db = await connectToDatabase();
    try {
        await db.collection('rooms').insertOne({ name: roomName, created: new Date() });
        return true;
    } catch (e) { return false; }
}

export async function getUserStats() {
    const db = await connectToDatabase();
    const onlineCount = await db.collection('users').countDocuments({ isOnline: true });
    const totalUsers = await db.collection('users').countDocuments();
    return { onlineCount, totalUsers };
}

export async function updateUserProfile(userId, data) {
    const db = await connectToDatabase();
    return await db.collection('users').updateOne({ userId }, { $set: data });
}