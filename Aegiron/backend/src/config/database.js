import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";
const connectionString = process.env.DATABASE_URL;

if(!connectionString){
    throw new Error ("DATABASE_URL is missing.");
    
}
const adapter = new PrismaPg ({
    connectionString,
    connectionTimeoutMillis:5000,
    options: "-c timezone=UTC",
});

export const prisma = new PrismaClient ({adapter});
