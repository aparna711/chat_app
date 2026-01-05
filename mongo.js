import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';

dotenv.config();

const DB_NAME = process.env.DB_NAME || 'chat_app';
// const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const MONGODB_URI = process.env.MONGODB_URI;
let client = null;
let db = null;

export async function connectToDatabase() {
    if (db) return db;
    try {
        if (!client) {
            client = new MongoClient(MONGODB_URI);
        }
        await client.connect();
        db = client.db(DB_NAME);
        
        console.log('✅ Connected to MongoDB');

        // Initialize Indexes
        await db.collection('messages').createIndex({ room: 1, timestamp: -1 });
        await db.collection('rooms').createIndex({ name: 1 }, { unique: true });
        await db.collection('users').createIndex({ socketId: 1 });
        await db.collection('users').createIndex({ email: 1 }, { unique: true });

        return db;
    } catch (error) {
        console.error('❌ MongoDB connection error:', error);
        throw error;
    }
}

/* --- User Operations --- */

export async function createUser(userData) {
    const database = await connectToDatabase();
    return await database.collection('users').insertOne(userData);
}
export async function getUserById(userId) {
    const database = await connectToDatabase();
    return await database.collection('users').findOne({ _id: new ObjectId(userId)  });
}
export async function getUserByEmail(email) {
    const database = await connectToDatabase();
    return await database.collection('users').findOne({ email });
}

export async function login(email, password) {
    const database = await connectToDatabase();
    const user = await database.collection('users').findOne({ email });
    if (user && await bcrypt.compare(password, user.password)) {
        const { password, ...userWithoutPassword } = user;
        return userWithoutPassword;
    }
    return false;
}

export async function updateUserOnlineStatus(userId, socketId, isOnline, room = null) {
    const database = await connectToDatabase();
    const updateData = { isOnline, socketId, lastSeen: new Date() };
    if (room !== undefined) updateData.room = room;

    await database.collection('users').updateOne(
        { email: userId }, // Assuming userId passed is the email or unique ID
        { $set: updateData }
    );
}

export async function removeUserBySocketId(socketId) {
    const database = await connectToDatabase();
    await database.collection('users').updateOne(
        { socketId },
        { $set: { isOnline: false, socketId: null, room: null } }
    );
}

export async function getUsersInRoom(room) {
    const database = await connectToDatabase();
    return await database.collection('users')
        .find({ room, isOnline: true })
        .project({ password: 0 })
        .toArray();
}

/* --- Room & Message Operations --- */

export async function saveMessage(message) {
    const database = await connectToDatabase();
    return await database.collection('messages').insertOne({
        ...message,
        timestamp: new Date()
    });
}

// Example helper for getting messages
export async function getMessages(roomName) {
    const db = await connectToDatabase();
    return await db.collection('messages')
        .find({ room: roomName })
        .sort({ timestamp: 1 }) // Oldest first
        .limit(50)             // Limit to last 50 messages
        .toArray();
}
// export async function getMessages(room, limit = 50) {
//     const database = await connectToDatabase();
//     const messages = await database.collection('messages')
//         .find({ room })
//         .sort({ timestamp: -1 })
//         .limit(limit)
//         .toArray();
//     return messages.reverse();
// }

export async function getAllActiveRooms() {
    const database = await connectToDatabase();
    const rooms = await database.collection('users').distinct('room', { room: { $ne: null } });
    
    return await Promise.all(rooms.map(async (roomName) => {
        const userCount = await database.collection('users').countDocuments({ room: roomName, isOnline: true });
        return { name: roomName, userCount };
    }));
}

export async function createRoom(roomName) {
    const database = await connectToDatabase();
    try {
        await database.collection('rooms').updateOne(
            { name: roomName },
            { $setOnInsert: { name: roomName, created: new Date() } },
            { upsert: true }
        );
        return true;
    } catch (error) {
        return false;
    }
}




// Example helper for getting online users
export async function getUsersInRoom() {
    const db = await connectToDatabase();
    return await db.collection('users')
        .find({ isOnline: true })
        .project({ password: 0 }) // Don't send passwords!
        .toArray();
}