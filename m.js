import { MongoClient, ObjectId } from 'mongodb';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';

dotenv.config();

const DB_NAME = process.env.DB_NAME || 'chat_app';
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
        
        console.log('Connected to MongoDB');

        await db.collection('messages').createIndex({ room: 1, timestamp: -1 });
        await db.collection('rooms').createIndex({ name: 1 }, { unique: true });
        await db.collection('users').createIndex({ socketId: 1 });
        await db.collection('users').createIndex({ email: 1 }, { unique: true });

        return db;
    } catch (error) {
        console.error('MongoDB connection error:', error);
        throw error;
    }
}

export async function createUser(userData) {
    const database = await connectToDatabase();
    return await database.collection('users').insertOne(userData);
}

export async function getUserById(userId) {
    const database = await connectToDatabase();
    return await database.collection('users').findOne({ _id: new ObjectId(userId) });
}

export async function getUserByEmail(email) {
    const database = await connectToDatabase();
    return await database.collection('users').findOne({ email });
}

export async function getPrivateRoom(roomName) {
    const database = await connectToDatabase();
    return await database.collection('rooms').findOne({ 
        name: roomName,
        isGroup: false 
    });
}

export async function roomExists(roomName) {
    const database = await connectToDatabase();
    const room = await database.collection('rooms').findOne({ name: roomName });
    return !!room;
}

export async function updateRoomParticipants(roomName, userId) {
    const database = await connectToDatabase();
    await database.collection('rooms').updateOne(
        { name: roomName },
        { 
            $addToSet: { participants: userId },
            $inc: { userCount: 1 },
            $set: { lastActivity: new Date() }
        },
        { upsert: true }
    );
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
    if (!ObjectId.isValid(userId)) return;
    const database = await connectToDatabase();
    const updateData = { isOnline, socketId, lastSeen: new Date() };
    if (room !== null) updateData.room = room;

    await database.collection('users').updateOne(
        { _id: new ObjectId(userId) },
        { $set: updateData }
    );
}

export async function getAllActiveRooms() {
    const database = await connectToDatabase();
    const rooms = await database.collection('rooms').find({ isActive: true }).toArray();
    return rooms.map(room => ({
        id: room._id,
        name: room.name,
        isGroup: room.isGroup || false,
        createdBy: room.createdBy,
        admins: room.admins || [],
        userCount: room.userCount || 0,
        createdAt: room.createdAt
    }));
}

export async function removeUserBySocketId(socketId) {
    const database = await connectToDatabase();
    await database.collection('users').updateOne(
        { socketId },
        { $set: { isOnline: false, socketId: null, room: null } }
    );
}

export async function saveMessage(data) {
    const db = await connectToDatabase();
    
    try {
        console.log('MONGO: saveMessage called with:', {
            room: data.room,
            senderId: data.senderId,
            text: data.text?.substring(0, 50) + '...',
            username: data.username
        });
        
        let senderIdObject;
        try {
            if (data.senderId instanceof ObjectId) {
                senderIdObject = data.senderId;
            } else if (data.senderId && ObjectId.isValid(data.senderId)) {
                senderIdObject = new ObjectId(data.senderId);
            } else {
                console.error('Invalid senderId format:', data.senderId);
                throw new Error('Invalid senderId format: ' + data.senderId);
            }
        } catch (error) {
            console.error('senderId conversion error:', error);
            throw error;
        }
        
        const isPrivate = data.room.includes('_') || data.isPrivate;
        
        const messageDocument = {
            room: data.room,
            senderId: senderIdObject,
            username: data.username || 'Unknown',
            text: data.text || '',
            timestamp: new Date(),
            isPrivate: isPrivate
        };
        
        if (isPrivate && data.room.includes('_')) {
            const ids = data.room.split('_');
            const currentUserId = senderIdObject.toString();
            const recipientId = ids.find(id => id !== currentUserId);
            
            if (recipientId && ObjectId.isValid(recipientId)) {
                messageDocument.recipientId = new ObjectId(recipientId);
                console.log('MONGO: Private message to recipient:', recipientId);
            }
        }
        
        console.log('MONGO: Inserting document:', {
            room: messageDocument.room,
            senderId: messageDocument.senderId.toString(),
            textLength: messageDocument.text.length,
            isPrivate: messageDocument.isPrivate
        });
        
        const result = await db.collection('messages').insertOne(messageDocument);
        
        const savedMessage = {
            _id: result.insertedId,
            senderId: messageDocument.senderId,
            username: messageDocument.username,
            text: messageDocument.text,
            timestamp: messageDocument.timestamp,
            room: messageDocument.room,
            isPrivate: messageDocument.isPrivate,
            recipientId: messageDocument.recipientId
        };
        
        console.log('MONGO: Message saved successfully. ID:', savedMessage._id.toString());
        return savedMessage;
        
    } catch (error) {
        console.error('MONGO: Error saving message:', error);
        console.error('MONGO: Error stack:', error.stack);
        throw error;
    }
}

export async function getMessages(roomName) {
    const db = await connectToDatabase();
    console.log(`MONGO: Fetching messages for room: "${roomName}"`);

    try {
        const messages = await db.collection('messages')
            .find({ room: roomName })
            .sort({ timestamp: 1 })
            .limit(100)
            .toArray();

        console.log(`MONGO: Found ${messages.length} messages.`);
        return messages;

    } catch (error) {
        console.error('MONGO Error:', error);
        throw error;
    }
}

export async function getRoomByRoomId(roomId) {
    const db = await connectToDatabase();
    return await db.collection('rooms').findOne({ 
        _id: new ObjectId(roomId) 
    });
}

export async function getRoomByName(roomName) {
    const database = await connectToDatabase();
    return await database.collection('rooms').findOne({ name: roomName });
}

export async function getUsersInRoom() {
    const db = await connectToDatabase();
    return await db.collection('users')
        .find({ isOnline: true })
        .project({ password: 0 })
        .toArray();
}

export async function createRoom(roomData) {
    const database = await connectToDatabase();
    const result = await database.collection('rooms').insertOne(roomData);
    return { insertedId: result.insertedId, ...roomData };
}

export async function getOnlineUsers() {
    const database = await connectToDatabase();
    return await database.collection('users')
        .find({ isOnline: true })
        .project({ password: 0, email: 0 })
        .toArray();
}

export const storeRefreshToken = async (tokenData) => {
    const db = await connectToDatabase();
    await db.collection('refreshTokens').insertOne(tokenData);
};

export const getRefreshToken = async (refreshToken) => {
    const db = await connectToDatabase();
    return await db.collection('refreshTokens').findOne({ refreshToken });
};

export const deleteRefreshToken = async (refreshToken) => {
    const db = await connectToDatabase();
    await db.collection('refreshTokens').deleteOne({ refreshToken });
};

export async function searchMessages(room, query) {
    const db = await connectToDatabase();
    return await db.collection('messages')
        .find({ 
            room,
            text: { $regex: query, $options: 'i' }
        })
        .sort({ timestamp: -1 })
        .limit(100)
        .toArray();
}

export async function getUnreadCount(userId, room = null) {
    const db = await connectToDatabase();
    const query = { 
        read: { $ne: true },
        senderId: { $ne: userId }
    };
    
    if (room) {
        query.room = room;
    } else {
        const userRooms = await db.collection('rooms')
            .find({ participants: userId })
            .toArray();
        query.room = { $in: userRooms.map(r => r.name) };
    }
    
    return await db.collection('messages').countDocuments(query);
}

export async function getUserConversations(userId) {
    const db = await connectToDatabase();
    
    const rooms = await db.collection('rooms')
        .find({ participants: userId })
        .toArray();
    
    const conversations = await Promise.all(
        rooms.map(async (room) => {
            const lastMessage = await db.collection('messages')
                .find({ room: room.name })
                .sort({ timestamp: -1 })
                .limit(1)
                .toArray();
            
            let otherParticipants = [];
            if (!room.isGroup && room.participants) {
                otherParticipants = room.participants
                    .filter(id => id !== userId)
                    .map(id => ({ id }));
            }
            
            return {
                roomId: room._id,
                roomName: room.name,
                isGroup: room.isGroup || false,
                lastMessage: lastMessage[0] || null,
                participants: room.participants || [],
                otherParticipants,
                unreadCount: await getUnreadCount(userId, room.name),
                createdAt: room.createdAt
            };
        })
    );
    
    return conversations.sort((a, b) => {
        const timeA = a.lastMessage?.timestamp || a.createdAt;
        const timeB = b.lastMessage?.timestamp || b.createdAt;
        return new Date(timeB) - new Date(timeA);
    });
}

export async function markMessagesAsRead(messageIds, userId) {
    const db = await connectToDatabase();
    const objectIds = messageIds.map(id => new ObjectId(id));
    
    return await db.collection('messages').updateMany(
        { 
            _id: { $in: objectIds },
            senderId: { $ne: userId }
        },
        { 
            $set: { 
                read: true, 
                readAt: new Date(),
                readBy: userId 
            } 
        }
    );
}

export async function getRoomStats(roomName) {
    const db = await connectToDatabase();
    
    const messageCount = await db.collection('messages')
        .countDocuments({ room: roomName });
    
    const firstMessage = await db.collection('messages')
        .find({ room: roomName })
        .sort({ timestamp: 1 })
        .limit(1)
        .toArray();
    
    const lastMessage = await db.collection('messages')
        .find({ room: roomName })
        .sort({ timestamp: -1 })
        .limit(1)
        .toArray();
    
    const room = await db.collection('rooms').findOne({ name: roomName });
    
    return {
        messageCount,
        firstMessage: firstMessage[0] || null,
        lastMessage: lastMessage[0] || null,
        roomInfo: room,
        activeParticipants: room?.participants?.length || 0
    };
}

export async function cleanupOldMessages(days = 30) {
    const db = await connectToDatabase();
    const cutoffDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    
    return await db.collection('messages').deleteMany({
        timestamp: { $lt: cutoffDate },
        isPinned: { $ne: true }
    });
}

export async function toggleMessagePin(messageId, pinned = true) {
    const db = await connectToDatabase();
    
    return await db.collection('messages').updateOne(
        { _id: new ObjectId(messageId) },
        { $set: { isPinned: pinned, pinnedAt: pinned ? new Date() : null } }
    );
}

export async function getPinnedMessages(roomName) {
    const db = await connectToDatabase();
    
    return await db.collection('messages')
        .find({ 
            room: roomName,
            isPinned: true 
        })
        .sort({ pinnedAt: -1 })
        .toArray();
}
