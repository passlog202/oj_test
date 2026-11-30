"use strict";
export const validate = validate20;
export default validate20;
const schema31 = {"$schema":"https://json-schema.org/draft/2020-12/schema","title":"OJ Judge status and terminal reason","description":"Canonical status names, MySQL numeric values and allowed reason codes. A full DTO can compose this schema with other properties.","type":"object","required":["status","judgeInfo"],"oneOf":[{"title":"PENDING","x-db-status":0,"properties":{"status":{"const":"PENDING"},"judgeInfo":{"type":"null"}}},{"title":"JUDGING","x-db-status":1,"properties":{"status":{"const":"JUDGING"},"judgeInfo":{"type":"null"}}},{"title":"ACCEPTED","x-db-status":2,"properties":{"status":{"const":"ACCEPTED"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["ACCEPTED"]},"message":{"type":"string"},"passedCount":{"type":"integer","minimum":0},"totalCount":{"type":"integer","minimum":0},"time":{"type":["integer","null"],"minimum":0},"memory":{"type":["integer","null"],"minimum":0}}}}},{"title":"WRONG_ANSWER","x-db-status":3,"properties":{"status":{"const":"WRONG_ANSWER"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["WRONG_ANSWER"]},"message":{"type":"string"},"passedCount":{"type":"integer","minimum":0},"totalCount":{"type":"integer","minimum":0},"time":{"type":["integer","null"],"minimum":0},"memory":{"type":["integer","null"],"minimum":0}}}}},{"title":"COMPILE_ERROR","x-db-status":4,"properties":{"status":{"const":"COMPILE_ERROR"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["COMPILE_ERROR"]},"message":{"type":"string"},"passedCount":{"type":"integer","minimum":0},"totalCount":{"type":"integer","minimum":0},"time":{"type":["integer","null"],"minimum":0},"memory":{"type":["integer","null"],"minimum":0}}}}},{"title":"RUNTIME_ERROR","x-db-status":5,"properties":{"status":{"const":"RUNTIME_ERROR"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["RUNTIME_ERROR"]},"message":{"type":"string"},"passedCount":{"type":"integer","minimum":0},"totalCount":{"type":"integer","minimum":0},"time":{"type":["integer","null"],"minimum":0},"memory":{"type":["integer","null"],"minimum":0}}}}},{"title":"TIME_LIMIT_EXCEEDED","x-db-status":6,"properties":{"status":{"const":"TIME_LIMIT_EXCEEDED"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["TIME_LIMIT_EXCEEDED"]},"message":{"type":"string"},"passedCount":{"type":"integer","minimum":0},"totalCount":{"type":"integer","minimum":0},"time":{"type":["integer","null"],"minimum":0},"memory":{"type":["integer","null"],"minimum":0}}}}},{"title":"MEMORY_LIMIT_EXCEEDED","x-db-status":7,"properties":{"status":{"const":"MEMORY_LIMIT_EXCEEDED"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["MEMORY_LIMIT_EXCEEDED"]},"message":{"type":"string"},"passedCount":{"type":"integer","minimum":0},"totalCount":{"type":"integer","minimum":0},"time":{"type":["integer","null"],"minimum":0},"memory":{"type":["integer","null"],"minimum":0}}}}},{"title":"SYSTEM_ERROR","x-db-status":8,"properties":{"status":{"const":"SYSTEM_ERROR"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["QUEUE_TIMEOUT","RETRY_EXHAUSTED","REVISION_UNAVAILABLE","EXECUTION_CONFIG_ERROR"]},"message":{"type":"string"},"passedCount":{"type":"null"},"totalCount":{"type":"null"},"time":{"type":"null"},"memory":{"type":"null"}}}}},{"title":"OUTPUT_LIMIT_EXCEEDED","x-db-status":9,"properties":{"status":{"const":"OUTPUT_LIMIT_EXCEEDED"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["OUTPUT_LIMIT_EXCEEDED"]},"message":{"type":"string"},"passedCount":{"type":"integer","minimum":0},"totalCount":{"type":"integer","minimum":0},"time":{"type":["integer","null"],"minimum":0},"memory":{"type":["integer","null"],"minimum":0}}}}},{"title":"COMPILE_LIMIT_EXCEEDED","x-db-status":10,"properties":{"status":{"const":"COMPILE_LIMIT_EXCEEDED"},"judgeInfo":{"type":"object","required":["reasonCode","message","passedCount","totalCount","time","memory"],"properties":{"reasonCode":{"enum":["COMPILE_LIMIT_EXCEEDED"]},"message":{"type":"string"},"passedCount":{"type":"integer","minimum":0},"totalCount":{"type":"integer","minimum":0},"time":{"type":["integer","null"],"minimum":0},"memory":{"type":["integer","null"],"minimum":0}}}}}],"$comment":"OJ architecture baseline v1.9.0.","$defs":{"StatusName":{"anyOf":[{"$ref":"#/oneOf/0/properties/status"},{"$ref":"#/oneOf/1/properties/status"},{"$ref":"#/oneOf/2/properties/status"},{"$ref":"#/oneOf/3/properties/status"},{"$ref":"#/oneOf/4/properties/status"},{"$ref":"#/oneOf/5/properties/status"},{"$ref":"#/oneOf/6/properties/status"},{"$ref":"#/oneOf/7/properties/status"},{"$ref":"#/oneOf/8/properties/status"},{"$ref":"#/oneOf/9/properties/status"},{"$ref":"#/oneOf/10/properties/status"}]}}};

function validate20(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){
let vErrors = null;
let errors = 0;
const evaluated0 = validate20.evaluated;
if(evaluated0.dynamicProps){
evaluated0.props = undefined;
}
if(evaluated0.dynamicItems){
evaluated0.items = undefined;
}
const _errs2 = errors;
let valid0 = false;
let passing0 = null;
const _errs3 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs4 = errors;
if("PENDING" !== data.status){
const err0 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/0/properties/status/const",keyword:"const",params:{allowedValue: "PENDING"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err0];
}
else {
vErrors.push(err0);
}
errors++;
}
var valid1 = _errs4 === errors;
}
else {
var valid1 = true;
}
if(valid1){
if(data.judgeInfo !== undefined){
const _errs5 = errors;
if(data.judgeInfo !== null){
const err1 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/0/properties/judgeInfo/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err1];
}
else {
vErrors.push(err1);
}
errors++;
}
var valid1 = _errs5 === errors;
}
else {
var valid1 = true;
}
}
}
var _valid0 = _errs3 === errors;
if(_valid0){
valid0 = true;
passing0 = 0;
var props0 = {};
props0.status = true;
props0.judgeInfo = true;
}
const _errs7 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs8 = errors;
if("JUDGING" !== data.status){
const err2 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/1/properties/status/const",keyword:"const",params:{allowedValue: "JUDGING"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err2];
}
else {
vErrors.push(err2);
}
errors++;
}
var valid2 = _errs8 === errors;
}
else {
var valid2 = true;
}
if(valid2){
if(data.judgeInfo !== undefined){
const _errs9 = errors;
if(data.judgeInfo !== null){
const err3 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/1/properties/judgeInfo/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err3];
}
else {
vErrors.push(err3);
}
errors++;
}
var valid2 = _errs9 === errors;
}
else {
var valid2 = true;
}
}
}
var _valid0 = _errs7 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 1];
}
else {
if(_valid0){
valid0 = true;
passing0 = 1;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs11 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs12 = errors;
if("ACCEPTED" !== data.status){
const err4 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/2/properties/status/const",keyword:"const",params:{allowedValue: "ACCEPTED"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err4];
}
else {
vErrors.push(err4);
}
errors++;
}
var valid3 = _errs12 === errors;
}
else {
var valid3 = true;
}
if(valid3){
if(data.judgeInfo !== undefined){
let data5 = data.judgeInfo;
const _errs13 = errors;
if(errors === _errs13){
if(data5 && typeof data5 == "object" && !Array.isArray(data5)){
let missing0;
if(((((((data5.reasonCode === undefined) && (missing0 = "reasonCode")) || ((data5.message === undefined) && (missing0 = "message"))) || ((data5.passedCount === undefined) && (missing0 = "passedCount"))) || ((data5.totalCount === undefined) && (missing0 = "totalCount"))) || ((data5.time === undefined) && (missing0 = "time"))) || ((data5.memory === undefined) && (missing0 = "memory"))){
const err5 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/2/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"};
if(vErrors === null){
vErrors = [err5];
}
else {
vErrors.push(err5);
}
errors++;
}
else {
if(data5.reasonCode !== undefined){
const _errs15 = errors;
if(!(data5.reasonCode === "ACCEPTED")){
const err6 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[2].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err6];
}
else {
vErrors.push(err6);
}
errors++;
}
var valid4 = _errs15 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data5.message !== undefined){
const _errs16 = errors;
if(typeof data5.message !== "string"){
const err7 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err7];
}
else {
vErrors.push(err7);
}
errors++;
}
var valid4 = _errs16 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data5.passedCount !== undefined){
let data8 = data5.passedCount;
const _errs18 = errors;
if(!(((typeof data8 == "number") && (!(data8 % 1) && !isNaN(data8))) && (isFinite(data8)))){
const err8 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err8];
}
else {
vErrors.push(err8);
}
errors++;
}
if(errors === _errs18){
if((typeof data8 == "number") && (isFinite(data8))){
if(data8 < 0 || isNaN(data8)){
const err9 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/passedCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err9];
}
else {
vErrors.push(err9);
}
errors++;
}
}
}
var valid4 = _errs18 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data5.totalCount !== undefined){
let data9 = data5.totalCount;
const _errs20 = errors;
if(!(((typeof data9 == "number") && (!(data9 % 1) && !isNaN(data9))) && (isFinite(data9)))){
const err10 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err10];
}
else {
vErrors.push(err10);
}
errors++;
}
if(errors === _errs20){
if((typeof data9 == "number") && (isFinite(data9))){
if(data9 < 0 || isNaN(data9)){
const err11 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/totalCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err11];
}
else {
vErrors.push(err11);
}
errors++;
}
}
}
var valid4 = _errs20 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data5.time !== undefined){
let data10 = data5.time;
const _errs22 = errors;
if((!(((typeof data10 == "number") && (!(data10 % 1) && !isNaN(data10))) && (isFinite(data10)))) && (data10 !== null)){
const err12 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: schema31.oneOf[2].properties.judgeInfo.properties.time.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err12];
}
else {
vErrors.push(err12);
}
errors++;
}
if(errors === _errs22){
if((typeof data10 == "number") && (isFinite(data10))){
if(data10 < 0 || isNaN(data10)){
const err13 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/time/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err13];
}
else {
vErrors.push(err13);
}
errors++;
}
}
}
var valid4 = _errs22 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data5.memory !== undefined){
let data11 = data5.memory;
const _errs24 = errors;
if((!(((typeof data11 == "number") && (!(data11 % 1) && !isNaN(data11))) && (isFinite(data11)))) && (data11 !== null)){
const err14 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: schema31.oneOf[2].properties.judgeInfo.properties.memory.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err14];
}
else {
vErrors.push(err14);
}
errors++;
}
if(errors === _errs24){
if((typeof data11 == "number") && (isFinite(data11))){
if(data11 < 0 || isNaN(data11)){
const err15 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/2/properties/judgeInfo/properties/memory/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err15];
}
else {
vErrors.push(err15);
}
errors++;
}
}
}
var valid4 = _errs24 === errors;
}
else {
var valid4 = true;
}
}
}
}
}
}
}
}
else {
const err16 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/2/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err16];
}
else {
vErrors.push(err16);
}
errors++;
}
}
var valid3 = _errs13 === errors;
}
else {
var valid3 = true;
}
}
}
var _valid0 = _errs11 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 2];
}
else {
if(_valid0){
valid0 = true;
passing0 = 2;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs26 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs27 = errors;
if("WRONG_ANSWER" !== data.status){
const err17 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/3/properties/status/const",keyword:"const",params:{allowedValue: "WRONG_ANSWER"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err17];
}
else {
vErrors.push(err17);
}
errors++;
}
var valid5 = _errs27 === errors;
}
else {
var valid5 = true;
}
if(valid5){
if(data.judgeInfo !== undefined){
let data13 = data.judgeInfo;
const _errs28 = errors;
if(errors === _errs28){
if(data13 && typeof data13 == "object" && !Array.isArray(data13)){
let missing1;
if(((((((data13.reasonCode === undefined) && (missing1 = "reasonCode")) || ((data13.message === undefined) && (missing1 = "message"))) || ((data13.passedCount === undefined) && (missing1 = "passedCount"))) || ((data13.totalCount === undefined) && (missing1 = "totalCount"))) || ((data13.time === undefined) && (missing1 = "time"))) || ((data13.memory === undefined) && (missing1 = "memory"))){
const err18 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/3/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"};
if(vErrors === null){
vErrors = [err18];
}
else {
vErrors.push(err18);
}
errors++;
}
else {
if(data13.reasonCode !== undefined){
const _errs30 = errors;
if(!(data13.reasonCode === "WRONG_ANSWER")){
const err19 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[3].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err19];
}
else {
vErrors.push(err19);
}
errors++;
}
var valid6 = _errs30 === errors;
}
else {
var valid6 = true;
}
if(valid6){
if(data13.message !== undefined){
const _errs31 = errors;
if(typeof data13.message !== "string"){
const err20 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err20];
}
else {
vErrors.push(err20);
}
errors++;
}
var valid6 = _errs31 === errors;
}
else {
var valid6 = true;
}
if(valid6){
if(data13.passedCount !== undefined){
let data16 = data13.passedCount;
const _errs33 = errors;
if(!(((typeof data16 == "number") && (!(data16 % 1) && !isNaN(data16))) && (isFinite(data16)))){
const err21 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err21];
}
else {
vErrors.push(err21);
}
errors++;
}
if(errors === _errs33){
if((typeof data16 == "number") && (isFinite(data16))){
if(data16 < 0 || isNaN(data16)){
const err22 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/passedCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err22];
}
else {
vErrors.push(err22);
}
errors++;
}
}
}
var valid6 = _errs33 === errors;
}
else {
var valid6 = true;
}
if(valid6){
if(data13.totalCount !== undefined){
let data17 = data13.totalCount;
const _errs35 = errors;
if(!(((typeof data17 == "number") && (!(data17 % 1) && !isNaN(data17))) && (isFinite(data17)))){
const err23 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err23];
}
else {
vErrors.push(err23);
}
errors++;
}
if(errors === _errs35){
if((typeof data17 == "number") && (isFinite(data17))){
if(data17 < 0 || isNaN(data17)){
const err24 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/totalCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err24];
}
else {
vErrors.push(err24);
}
errors++;
}
}
}
var valid6 = _errs35 === errors;
}
else {
var valid6 = true;
}
if(valid6){
if(data13.time !== undefined){
let data18 = data13.time;
const _errs37 = errors;
if((!(((typeof data18 == "number") && (!(data18 % 1) && !isNaN(data18))) && (isFinite(data18)))) && (data18 !== null)){
const err25 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: schema31.oneOf[3].properties.judgeInfo.properties.time.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err25];
}
else {
vErrors.push(err25);
}
errors++;
}
if(errors === _errs37){
if((typeof data18 == "number") && (isFinite(data18))){
if(data18 < 0 || isNaN(data18)){
const err26 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/time/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err26];
}
else {
vErrors.push(err26);
}
errors++;
}
}
}
var valid6 = _errs37 === errors;
}
else {
var valid6 = true;
}
if(valid6){
if(data13.memory !== undefined){
let data19 = data13.memory;
const _errs39 = errors;
if((!(((typeof data19 == "number") && (!(data19 % 1) && !isNaN(data19))) && (isFinite(data19)))) && (data19 !== null)){
const err27 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: schema31.oneOf[3].properties.judgeInfo.properties.memory.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err27];
}
else {
vErrors.push(err27);
}
errors++;
}
if(errors === _errs39){
if((typeof data19 == "number") && (isFinite(data19))){
if(data19 < 0 || isNaN(data19)){
const err28 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/3/properties/judgeInfo/properties/memory/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err28];
}
else {
vErrors.push(err28);
}
errors++;
}
}
}
var valid6 = _errs39 === errors;
}
else {
var valid6 = true;
}
}
}
}
}
}
}
}
else {
const err29 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/3/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err29];
}
else {
vErrors.push(err29);
}
errors++;
}
}
var valid5 = _errs28 === errors;
}
else {
var valid5 = true;
}
}
}
var _valid0 = _errs26 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 3];
}
else {
if(_valid0){
valid0 = true;
passing0 = 3;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs41 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs42 = errors;
if("COMPILE_ERROR" !== data.status){
const err30 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/4/properties/status/const",keyword:"const",params:{allowedValue: "COMPILE_ERROR"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err30];
}
else {
vErrors.push(err30);
}
errors++;
}
var valid7 = _errs42 === errors;
}
else {
var valid7 = true;
}
if(valid7){
if(data.judgeInfo !== undefined){
let data21 = data.judgeInfo;
const _errs43 = errors;
if(errors === _errs43){
if(data21 && typeof data21 == "object" && !Array.isArray(data21)){
let missing2;
if(((((((data21.reasonCode === undefined) && (missing2 = "reasonCode")) || ((data21.message === undefined) && (missing2 = "message"))) || ((data21.passedCount === undefined) && (missing2 = "passedCount"))) || ((data21.totalCount === undefined) && (missing2 = "totalCount"))) || ((data21.time === undefined) && (missing2 = "time"))) || ((data21.memory === undefined) && (missing2 = "memory"))){
const err31 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/4/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing2},message:"must have required property '"+missing2+"'"};
if(vErrors === null){
vErrors = [err31];
}
else {
vErrors.push(err31);
}
errors++;
}
else {
if(data21.reasonCode !== undefined){
const _errs45 = errors;
if(!(data21.reasonCode === "COMPILE_ERROR")){
const err32 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[4].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err32];
}
else {
vErrors.push(err32);
}
errors++;
}
var valid8 = _errs45 === errors;
}
else {
var valid8 = true;
}
if(valid8){
if(data21.message !== undefined){
const _errs46 = errors;
if(typeof data21.message !== "string"){
const err33 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err33];
}
else {
vErrors.push(err33);
}
errors++;
}
var valid8 = _errs46 === errors;
}
else {
var valid8 = true;
}
if(valid8){
if(data21.passedCount !== undefined){
let data24 = data21.passedCount;
const _errs48 = errors;
if(!(((typeof data24 == "number") && (!(data24 % 1) && !isNaN(data24))) && (isFinite(data24)))){
const err34 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err34];
}
else {
vErrors.push(err34);
}
errors++;
}
if(errors === _errs48){
if((typeof data24 == "number") && (isFinite(data24))){
if(data24 < 0 || isNaN(data24)){
const err35 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/passedCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err35];
}
else {
vErrors.push(err35);
}
errors++;
}
}
}
var valid8 = _errs48 === errors;
}
else {
var valid8 = true;
}
if(valid8){
if(data21.totalCount !== undefined){
let data25 = data21.totalCount;
const _errs50 = errors;
if(!(((typeof data25 == "number") && (!(data25 % 1) && !isNaN(data25))) && (isFinite(data25)))){
const err36 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err36];
}
else {
vErrors.push(err36);
}
errors++;
}
if(errors === _errs50){
if((typeof data25 == "number") && (isFinite(data25))){
if(data25 < 0 || isNaN(data25)){
const err37 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/totalCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err37];
}
else {
vErrors.push(err37);
}
errors++;
}
}
}
var valid8 = _errs50 === errors;
}
else {
var valid8 = true;
}
if(valid8){
if(data21.time !== undefined){
let data26 = data21.time;
const _errs52 = errors;
if((!(((typeof data26 == "number") && (!(data26 % 1) && !isNaN(data26))) && (isFinite(data26)))) && (data26 !== null)){
const err38 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: schema31.oneOf[4].properties.judgeInfo.properties.time.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err38];
}
else {
vErrors.push(err38);
}
errors++;
}
if(errors === _errs52){
if((typeof data26 == "number") && (isFinite(data26))){
if(data26 < 0 || isNaN(data26)){
const err39 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/time/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err39];
}
else {
vErrors.push(err39);
}
errors++;
}
}
}
var valid8 = _errs52 === errors;
}
else {
var valid8 = true;
}
if(valid8){
if(data21.memory !== undefined){
let data27 = data21.memory;
const _errs54 = errors;
if((!(((typeof data27 == "number") && (!(data27 % 1) && !isNaN(data27))) && (isFinite(data27)))) && (data27 !== null)){
const err40 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: schema31.oneOf[4].properties.judgeInfo.properties.memory.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err40];
}
else {
vErrors.push(err40);
}
errors++;
}
if(errors === _errs54){
if((typeof data27 == "number") && (isFinite(data27))){
if(data27 < 0 || isNaN(data27)){
const err41 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/4/properties/judgeInfo/properties/memory/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err41];
}
else {
vErrors.push(err41);
}
errors++;
}
}
}
var valid8 = _errs54 === errors;
}
else {
var valid8 = true;
}
}
}
}
}
}
}
}
else {
const err42 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/4/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err42];
}
else {
vErrors.push(err42);
}
errors++;
}
}
var valid7 = _errs43 === errors;
}
else {
var valid7 = true;
}
}
}
var _valid0 = _errs41 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 4];
}
else {
if(_valid0){
valid0 = true;
passing0 = 4;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs56 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs57 = errors;
if("RUNTIME_ERROR" !== data.status){
const err43 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/5/properties/status/const",keyword:"const",params:{allowedValue: "RUNTIME_ERROR"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err43];
}
else {
vErrors.push(err43);
}
errors++;
}
var valid9 = _errs57 === errors;
}
else {
var valid9 = true;
}
if(valid9){
if(data.judgeInfo !== undefined){
let data29 = data.judgeInfo;
const _errs58 = errors;
if(errors === _errs58){
if(data29 && typeof data29 == "object" && !Array.isArray(data29)){
let missing3;
if(((((((data29.reasonCode === undefined) && (missing3 = "reasonCode")) || ((data29.message === undefined) && (missing3 = "message"))) || ((data29.passedCount === undefined) && (missing3 = "passedCount"))) || ((data29.totalCount === undefined) && (missing3 = "totalCount"))) || ((data29.time === undefined) && (missing3 = "time"))) || ((data29.memory === undefined) && (missing3 = "memory"))){
const err44 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/5/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing3},message:"must have required property '"+missing3+"'"};
if(vErrors === null){
vErrors = [err44];
}
else {
vErrors.push(err44);
}
errors++;
}
else {
if(data29.reasonCode !== undefined){
const _errs60 = errors;
if(!(data29.reasonCode === "RUNTIME_ERROR")){
const err45 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[5].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err45];
}
else {
vErrors.push(err45);
}
errors++;
}
var valid10 = _errs60 === errors;
}
else {
var valid10 = true;
}
if(valid10){
if(data29.message !== undefined){
const _errs61 = errors;
if(typeof data29.message !== "string"){
const err46 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err46];
}
else {
vErrors.push(err46);
}
errors++;
}
var valid10 = _errs61 === errors;
}
else {
var valid10 = true;
}
if(valid10){
if(data29.passedCount !== undefined){
let data32 = data29.passedCount;
const _errs63 = errors;
if(!(((typeof data32 == "number") && (!(data32 % 1) && !isNaN(data32))) && (isFinite(data32)))){
const err47 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err47];
}
else {
vErrors.push(err47);
}
errors++;
}
if(errors === _errs63){
if((typeof data32 == "number") && (isFinite(data32))){
if(data32 < 0 || isNaN(data32)){
const err48 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/passedCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err48];
}
else {
vErrors.push(err48);
}
errors++;
}
}
}
var valid10 = _errs63 === errors;
}
else {
var valid10 = true;
}
if(valid10){
if(data29.totalCount !== undefined){
let data33 = data29.totalCount;
const _errs65 = errors;
if(!(((typeof data33 == "number") && (!(data33 % 1) && !isNaN(data33))) && (isFinite(data33)))){
const err49 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err49];
}
else {
vErrors.push(err49);
}
errors++;
}
if(errors === _errs65){
if((typeof data33 == "number") && (isFinite(data33))){
if(data33 < 0 || isNaN(data33)){
const err50 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/totalCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err50];
}
else {
vErrors.push(err50);
}
errors++;
}
}
}
var valid10 = _errs65 === errors;
}
else {
var valid10 = true;
}
if(valid10){
if(data29.time !== undefined){
let data34 = data29.time;
const _errs67 = errors;
if((!(((typeof data34 == "number") && (!(data34 % 1) && !isNaN(data34))) && (isFinite(data34)))) && (data34 !== null)){
const err51 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: schema31.oneOf[5].properties.judgeInfo.properties.time.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err51];
}
else {
vErrors.push(err51);
}
errors++;
}
if(errors === _errs67){
if((typeof data34 == "number") && (isFinite(data34))){
if(data34 < 0 || isNaN(data34)){
const err52 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/time/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err52];
}
else {
vErrors.push(err52);
}
errors++;
}
}
}
var valid10 = _errs67 === errors;
}
else {
var valid10 = true;
}
if(valid10){
if(data29.memory !== undefined){
let data35 = data29.memory;
const _errs69 = errors;
if((!(((typeof data35 == "number") && (!(data35 % 1) && !isNaN(data35))) && (isFinite(data35)))) && (data35 !== null)){
const err53 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: schema31.oneOf[5].properties.judgeInfo.properties.memory.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err53];
}
else {
vErrors.push(err53);
}
errors++;
}
if(errors === _errs69){
if((typeof data35 == "number") && (isFinite(data35))){
if(data35 < 0 || isNaN(data35)){
const err54 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/5/properties/judgeInfo/properties/memory/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err54];
}
else {
vErrors.push(err54);
}
errors++;
}
}
}
var valid10 = _errs69 === errors;
}
else {
var valid10 = true;
}
}
}
}
}
}
}
}
else {
const err55 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/5/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err55];
}
else {
vErrors.push(err55);
}
errors++;
}
}
var valid9 = _errs58 === errors;
}
else {
var valid9 = true;
}
}
}
var _valid0 = _errs56 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 5];
}
else {
if(_valid0){
valid0 = true;
passing0 = 5;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs71 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs72 = errors;
if("TIME_LIMIT_EXCEEDED" !== data.status){
const err56 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/6/properties/status/const",keyword:"const",params:{allowedValue: "TIME_LIMIT_EXCEEDED"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err56];
}
else {
vErrors.push(err56);
}
errors++;
}
var valid11 = _errs72 === errors;
}
else {
var valid11 = true;
}
if(valid11){
if(data.judgeInfo !== undefined){
let data37 = data.judgeInfo;
const _errs73 = errors;
if(errors === _errs73){
if(data37 && typeof data37 == "object" && !Array.isArray(data37)){
let missing4;
if(((((((data37.reasonCode === undefined) && (missing4 = "reasonCode")) || ((data37.message === undefined) && (missing4 = "message"))) || ((data37.passedCount === undefined) && (missing4 = "passedCount"))) || ((data37.totalCount === undefined) && (missing4 = "totalCount"))) || ((data37.time === undefined) && (missing4 = "time"))) || ((data37.memory === undefined) && (missing4 = "memory"))){
const err57 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/6/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing4},message:"must have required property '"+missing4+"'"};
if(vErrors === null){
vErrors = [err57];
}
else {
vErrors.push(err57);
}
errors++;
}
else {
if(data37.reasonCode !== undefined){
const _errs75 = errors;
if(!(data37.reasonCode === "TIME_LIMIT_EXCEEDED")){
const err58 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[6].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err58];
}
else {
vErrors.push(err58);
}
errors++;
}
var valid12 = _errs75 === errors;
}
else {
var valid12 = true;
}
if(valid12){
if(data37.message !== undefined){
const _errs76 = errors;
if(typeof data37.message !== "string"){
const err59 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err59];
}
else {
vErrors.push(err59);
}
errors++;
}
var valid12 = _errs76 === errors;
}
else {
var valid12 = true;
}
if(valid12){
if(data37.passedCount !== undefined){
let data40 = data37.passedCount;
const _errs78 = errors;
if(!(((typeof data40 == "number") && (!(data40 % 1) && !isNaN(data40))) && (isFinite(data40)))){
const err60 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err60];
}
else {
vErrors.push(err60);
}
errors++;
}
if(errors === _errs78){
if((typeof data40 == "number") && (isFinite(data40))){
if(data40 < 0 || isNaN(data40)){
const err61 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/passedCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err61];
}
else {
vErrors.push(err61);
}
errors++;
}
}
}
var valid12 = _errs78 === errors;
}
else {
var valid12 = true;
}
if(valid12){
if(data37.totalCount !== undefined){
let data41 = data37.totalCount;
const _errs80 = errors;
if(!(((typeof data41 == "number") && (!(data41 % 1) && !isNaN(data41))) && (isFinite(data41)))){
const err62 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err62];
}
else {
vErrors.push(err62);
}
errors++;
}
if(errors === _errs80){
if((typeof data41 == "number") && (isFinite(data41))){
if(data41 < 0 || isNaN(data41)){
const err63 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/totalCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err63];
}
else {
vErrors.push(err63);
}
errors++;
}
}
}
var valid12 = _errs80 === errors;
}
else {
var valid12 = true;
}
if(valid12){
if(data37.time !== undefined){
let data42 = data37.time;
const _errs82 = errors;
if((!(((typeof data42 == "number") && (!(data42 % 1) && !isNaN(data42))) && (isFinite(data42)))) && (data42 !== null)){
const err64 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: schema31.oneOf[6].properties.judgeInfo.properties.time.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err64];
}
else {
vErrors.push(err64);
}
errors++;
}
if(errors === _errs82){
if((typeof data42 == "number") && (isFinite(data42))){
if(data42 < 0 || isNaN(data42)){
const err65 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/time/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err65];
}
else {
vErrors.push(err65);
}
errors++;
}
}
}
var valid12 = _errs82 === errors;
}
else {
var valid12 = true;
}
if(valid12){
if(data37.memory !== undefined){
let data43 = data37.memory;
const _errs84 = errors;
if((!(((typeof data43 == "number") && (!(data43 % 1) && !isNaN(data43))) && (isFinite(data43)))) && (data43 !== null)){
const err66 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: schema31.oneOf[6].properties.judgeInfo.properties.memory.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err66];
}
else {
vErrors.push(err66);
}
errors++;
}
if(errors === _errs84){
if((typeof data43 == "number") && (isFinite(data43))){
if(data43 < 0 || isNaN(data43)){
const err67 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/6/properties/judgeInfo/properties/memory/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err67];
}
else {
vErrors.push(err67);
}
errors++;
}
}
}
var valid12 = _errs84 === errors;
}
else {
var valid12 = true;
}
}
}
}
}
}
}
}
else {
const err68 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/6/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err68];
}
else {
vErrors.push(err68);
}
errors++;
}
}
var valid11 = _errs73 === errors;
}
else {
var valid11 = true;
}
}
}
var _valid0 = _errs71 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 6];
}
else {
if(_valid0){
valid0 = true;
passing0 = 6;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs86 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs87 = errors;
if("MEMORY_LIMIT_EXCEEDED" !== data.status){
const err69 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/7/properties/status/const",keyword:"const",params:{allowedValue: "MEMORY_LIMIT_EXCEEDED"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err69];
}
else {
vErrors.push(err69);
}
errors++;
}
var valid13 = _errs87 === errors;
}
else {
var valid13 = true;
}
if(valid13){
if(data.judgeInfo !== undefined){
let data45 = data.judgeInfo;
const _errs88 = errors;
if(errors === _errs88){
if(data45 && typeof data45 == "object" && !Array.isArray(data45)){
let missing5;
if(((((((data45.reasonCode === undefined) && (missing5 = "reasonCode")) || ((data45.message === undefined) && (missing5 = "message"))) || ((data45.passedCount === undefined) && (missing5 = "passedCount"))) || ((data45.totalCount === undefined) && (missing5 = "totalCount"))) || ((data45.time === undefined) && (missing5 = "time"))) || ((data45.memory === undefined) && (missing5 = "memory"))){
const err70 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/7/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing5},message:"must have required property '"+missing5+"'"};
if(vErrors === null){
vErrors = [err70];
}
else {
vErrors.push(err70);
}
errors++;
}
else {
if(data45.reasonCode !== undefined){
const _errs90 = errors;
if(!(data45.reasonCode === "MEMORY_LIMIT_EXCEEDED")){
const err71 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[7].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err71];
}
else {
vErrors.push(err71);
}
errors++;
}
var valid14 = _errs90 === errors;
}
else {
var valid14 = true;
}
if(valid14){
if(data45.message !== undefined){
const _errs91 = errors;
if(typeof data45.message !== "string"){
const err72 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err72];
}
else {
vErrors.push(err72);
}
errors++;
}
var valid14 = _errs91 === errors;
}
else {
var valid14 = true;
}
if(valid14){
if(data45.passedCount !== undefined){
let data48 = data45.passedCount;
const _errs93 = errors;
if(!(((typeof data48 == "number") && (!(data48 % 1) && !isNaN(data48))) && (isFinite(data48)))){
const err73 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err73];
}
else {
vErrors.push(err73);
}
errors++;
}
if(errors === _errs93){
if((typeof data48 == "number") && (isFinite(data48))){
if(data48 < 0 || isNaN(data48)){
const err74 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/passedCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err74];
}
else {
vErrors.push(err74);
}
errors++;
}
}
}
var valid14 = _errs93 === errors;
}
else {
var valid14 = true;
}
if(valid14){
if(data45.totalCount !== undefined){
let data49 = data45.totalCount;
const _errs95 = errors;
if(!(((typeof data49 == "number") && (!(data49 % 1) && !isNaN(data49))) && (isFinite(data49)))){
const err75 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err75];
}
else {
vErrors.push(err75);
}
errors++;
}
if(errors === _errs95){
if((typeof data49 == "number") && (isFinite(data49))){
if(data49 < 0 || isNaN(data49)){
const err76 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/totalCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err76];
}
else {
vErrors.push(err76);
}
errors++;
}
}
}
var valid14 = _errs95 === errors;
}
else {
var valid14 = true;
}
if(valid14){
if(data45.time !== undefined){
let data50 = data45.time;
const _errs97 = errors;
if((!(((typeof data50 == "number") && (!(data50 % 1) && !isNaN(data50))) && (isFinite(data50)))) && (data50 !== null)){
const err77 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: schema31.oneOf[7].properties.judgeInfo.properties.time.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err77];
}
else {
vErrors.push(err77);
}
errors++;
}
if(errors === _errs97){
if((typeof data50 == "number") && (isFinite(data50))){
if(data50 < 0 || isNaN(data50)){
const err78 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/time/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err78];
}
else {
vErrors.push(err78);
}
errors++;
}
}
}
var valid14 = _errs97 === errors;
}
else {
var valid14 = true;
}
if(valid14){
if(data45.memory !== undefined){
let data51 = data45.memory;
const _errs99 = errors;
if((!(((typeof data51 == "number") && (!(data51 % 1) && !isNaN(data51))) && (isFinite(data51)))) && (data51 !== null)){
const err79 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: schema31.oneOf[7].properties.judgeInfo.properties.memory.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err79];
}
else {
vErrors.push(err79);
}
errors++;
}
if(errors === _errs99){
if((typeof data51 == "number") && (isFinite(data51))){
if(data51 < 0 || isNaN(data51)){
const err80 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/7/properties/judgeInfo/properties/memory/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err80];
}
else {
vErrors.push(err80);
}
errors++;
}
}
}
var valid14 = _errs99 === errors;
}
else {
var valid14 = true;
}
}
}
}
}
}
}
}
else {
const err81 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/7/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err81];
}
else {
vErrors.push(err81);
}
errors++;
}
}
var valid13 = _errs88 === errors;
}
else {
var valid13 = true;
}
}
}
var _valid0 = _errs86 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 7];
}
else {
if(_valid0){
valid0 = true;
passing0 = 7;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs101 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs102 = errors;
if("SYSTEM_ERROR" !== data.status){
const err82 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/8/properties/status/const",keyword:"const",params:{allowedValue: "SYSTEM_ERROR"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err82];
}
else {
vErrors.push(err82);
}
errors++;
}
var valid15 = _errs102 === errors;
}
else {
var valid15 = true;
}
if(valid15){
if(data.judgeInfo !== undefined){
let data53 = data.judgeInfo;
const _errs103 = errors;
if(errors === _errs103){
if(data53 && typeof data53 == "object" && !Array.isArray(data53)){
let missing6;
if(((((((data53.reasonCode === undefined) && (missing6 = "reasonCode")) || ((data53.message === undefined) && (missing6 = "message"))) || ((data53.passedCount === undefined) && (missing6 = "passedCount"))) || ((data53.totalCount === undefined) && (missing6 = "totalCount"))) || ((data53.time === undefined) && (missing6 = "time"))) || ((data53.memory === undefined) && (missing6 = "memory"))){
const err83 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/8/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing6},message:"must have required property '"+missing6+"'"};
if(vErrors === null){
vErrors = [err83];
}
else {
vErrors.push(err83);
}
errors++;
}
else {
if(data53.reasonCode !== undefined){
let data54 = data53.reasonCode;
const _errs105 = errors;
if(!((((data54 === "QUEUE_TIMEOUT") || (data54 === "RETRY_EXHAUSTED")) || (data54 === "REVISION_UNAVAILABLE")) || (data54 === "EXECUTION_CONFIG_ERROR"))){
const err84 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/8/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[8].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err84];
}
else {
vErrors.push(err84);
}
errors++;
}
var valid16 = _errs105 === errors;
}
else {
var valid16 = true;
}
if(valid16){
if(data53.message !== undefined){
const _errs106 = errors;
if(typeof data53.message !== "string"){
const err85 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/8/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err85];
}
else {
vErrors.push(err85);
}
errors++;
}
var valid16 = _errs106 === errors;
}
else {
var valid16 = true;
}
if(valid16){
if(data53.passedCount !== undefined){
const _errs108 = errors;
if(data53.passedCount !== null){
const err86 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/8/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err86];
}
else {
vErrors.push(err86);
}
errors++;
}
var valid16 = _errs108 === errors;
}
else {
var valid16 = true;
}
if(valid16){
if(data53.totalCount !== undefined){
const _errs110 = errors;
if(data53.totalCount !== null){
const err87 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/8/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err87];
}
else {
vErrors.push(err87);
}
errors++;
}
var valid16 = _errs110 === errors;
}
else {
var valid16 = true;
}
if(valid16){
if(data53.time !== undefined){
const _errs112 = errors;
if(data53.time !== null){
const err88 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/8/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err88];
}
else {
vErrors.push(err88);
}
errors++;
}
var valid16 = _errs112 === errors;
}
else {
var valid16 = true;
}
if(valid16){
if(data53.memory !== undefined){
const _errs114 = errors;
if(data53.memory !== null){
const err89 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/8/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err89];
}
else {
vErrors.push(err89);
}
errors++;
}
var valid16 = _errs114 === errors;
}
else {
var valid16 = true;
}
}
}
}
}
}
}
}
else {
const err90 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/8/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err90];
}
else {
vErrors.push(err90);
}
errors++;
}
}
var valid15 = _errs103 === errors;
}
else {
var valid15 = true;
}
}
}
var _valid0 = _errs101 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 8];
}
else {
if(_valid0){
valid0 = true;
passing0 = 8;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs116 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs117 = errors;
if("OUTPUT_LIMIT_EXCEEDED" !== data.status){
const err91 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/9/properties/status/const",keyword:"const",params:{allowedValue: "OUTPUT_LIMIT_EXCEEDED"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err91];
}
else {
vErrors.push(err91);
}
errors++;
}
var valid17 = _errs117 === errors;
}
else {
var valid17 = true;
}
if(valid17){
if(data.judgeInfo !== undefined){
let data61 = data.judgeInfo;
const _errs118 = errors;
if(errors === _errs118){
if(data61 && typeof data61 == "object" && !Array.isArray(data61)){
let missing7;
if(((((((data61.reasonCode === undefined) && (missing7 = "reasonCode")) || ((data61.message === undefined) && (missing7 = "message"))) || ((data61.passedCount === undefined) && (missing7 = "passedCount"))) || ((data61.totalCount === undefined) && (missing7 = "totalCount"))) || ((data61.time === undefined) && (missing7 = "time"))) || ((data61.memory === undefined) && (missing7 = "memory"))){
const err92 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/9/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing7},message:"must have required property '"+missing7+"'"};
if(vErrors === null){
vErrors = [err92];
}
else {
vErrors.push(err92);
}
errors++;
}
else {
if(data61.reasonCode !== undefined){
const _errs120 = errors;
if(!(data61.reasonCode === "OUTPUT_LIMIT_EXCEEDED")){
const err93 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[9].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err93];
}
else {
vErrors.push(err93);
}
errors++;
}
var valid18 = _errs120 === errors;
}
else {
var valid18 = true;
}
if(valid18){
if(data61.message !== undefined){
const _errs121 = errors;
if(typeof data61.message !== "string"){
const err94 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err94];
}
else {
vErrors.push(err94);
}
errors++;
}
var valid18 = _errs121 === errors;
}
else {
var valid18 = true;
}
if(valid18){
if(data61.passedCount !== undefined){
let data64 = data61.passedCount;
const _errs123 = errors;
if(!(((typeof data64 == "number") && (!(data64 % 1) && !isNaN(data64))) && (isFinite(data64)))){
const err95 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err95];
}
else {
vErrors.push(err95);
}
errors++;
}
if(errors === _errs123){
if((typeof data64 == "number") && (isFinite(data64))){
if(data64 < 0 || isNaN(data64)){
const err96 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/passedCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err96];
}
else {
vErrors.push(err96);
}
errors++;
}
}
}
var valid18 = _errs123 === errors;
}
else {
var valid18 = true;
}
if(valid18){
if(data61.totalCount !== undefined){
let data65 = data61.totalCount;
const _errs125 = errors;
if(!(((typeof data65 == "number") && (!(data65 % 1) && !isNaN(data65))) && (isFinite(data65)))){
const err97 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err97];
}
else {
vErrors.push(err97);
}
errors++;
}
if(errors === _errs125){
if((typeof data65 == "number") && (isFinite(data65))){
if(data65 < 0 || isNaN(data65)){
const err98 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/totalCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err98];
}
else {
vErrors.push(err98);
}
errors++;
}
}
}
var valid18 = _errs125 === errors;
}
else {
var valid18 = true;
}
if(valid18){
if(data61.time !== undefined){
let data66 = data61.time;
const _errs127 = errors;
if((!(((typeof data66 == "number") && (!(data66 % 1) && !isNaN(data66))) && (isFinite(data66)))) && (data66 !== null)){
const err99 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: schema31.oneOf[9].properties.judgeInfo.properties.time.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err99];
}
else {
vErrors.push(err99);
}
errors++;
}
if(errors === _errs127){
if((typeof data66 == "number") && (isFinite(data66))){
if(data66 < 0 || isNaN(data66)){
const err100 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/time/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err100];
}
else {
vErrors.push(err100);
}
errors++;
}
}
}
var valid18 = _errs127 === errors;
}
else {
var valid18 = true;
}
if(valid18){
if(data61.memory !== undefined){
let data67 = data61.memory;
const _errs129 = errors;
if((!(((typeof data67 == "number") && (!(data67 % 1) && !isNaN(data67))) && (isFinite(data67)))) && (data67 !== null)){
const err101 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: schema31.oneOf[9].properties.judgeInfo.properties.memory.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err101];
}
else {
vErrors.push(err101);
}
errors++;
}
if(errors === _errs129){
if((typeof data67 == "number") && (isFinite(data67))){
if(data67 < 0 || isNaN(data67)){
const err102 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/9/properties/judgeInfo/properties/memory/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err102];
}
else {
vErrors.push(err102);
}
errors++;
}
}
}
var valid18 = _errs129 === errors;
}
else {
var valid18 = true;
}
}
}
}
}
}
}
}
else {
const err103 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/9/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err103];
}
else {
vErrors.push(err103);
}
errors++;
}
}
var valid17 = _errs118 === errors;
}
else {
var valid17 = true;
}
}
}
var _valid0 = _errs116 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 9];
}
else {
if(_valid0){
valid0 = true;
passing0 = 9;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
const _errs131 = errors;
if(data && typeof data == "object" && !Array.isArray(data)){
if(data.status !== undefined){
const _errs132 = errors;
if("COMPILE_LIMIT_EXCEEDED" !== data.status){
const err104 = {instancePath:instancePath+"/status",schemaPath:"#/oneOf/10/properties/status/const",keyword:"const",params:{allowedValue: "COMPILE_LIMIT_EXCEEDED"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err104];
}
else {
vErrors.push(err104);
}
errors++;
}
var valid19 = _errs132 === errors;
}
else {
var valid19 = true;
}
if(valid19){
if(data.judgeInfo !== undefined){
let data69 = data.judgeInfo;
const _errs133 = errors;
if(errors === _errs133){
if(data69 && typeof data69 == "object" && !Array.isArray(data69)){
let missing8;
if(((((((data69.reasonCode === undefined) && (missing8 = "reasonCode")) || ((data69.message === undefined) && (missing8 = "message"))) || ((data69.passedCount === undefined) && (missing8 = "passedCount"))) || ((data69.totalCount === undefined) && (missing8 = "totalCount"))) || ((data69.time === undefined) && (missing8 = "time"))) || ((data69.memory === undefined) && (missing8 = "memory"))){
const err105 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/10/properties/judgeInfo/required",keyword:"required",params:{missingProperty: missing8},message:"must have required property '"+missing8+"'"};
if(vErrors === null){
vErrors = [err105];
}
else {
vErrors.push(err105);
}
errors++;
}
else {
if(data69.reasonCode !== undefined){
const _errs135 = errors;
if(!(data69.reasonCode === "COMPILE_LIMIT_EXCEEDED")){
const err106 = {instancePath:instancePath+"/judgeInfo/reasonCode",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/reasonCode/enum",keyword:"enum",params:{allowedValues: schema31.oneOf[10].properties.judgeInfo.properties.reasonCode.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err106];
}
else {
vErrors.push(err106);
}
errors++;
}
var valid20 = _errs135 === errors;
}
else {
var valid20 = true;
}
if(valid20){
if(data69.message !== undefined){
const _errs136 = errors;
if(typeof data69.message !== "string"){
const err107 = {instancePath:instancePath+"/judgeInfo/message",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err107];
}
else {
vErrors.push(err107);
}
errors++;
}
var valid20 = _errs136 === errors;
}
else {
var valid20 = true;
}
if(valid20){
if(data69.passedCount !== undefined){
let data72 = data69.passedCount;
const _errs138 = errors;
if(!(((typeof data72 == "number") && (!(data72 % 1) && !isNaN(data72))) && (isFinite(data72)))){
const err108 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/passedCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err108];
}
else {
vErrors.push(err108);
}
errors++;
}
if(errors === _errs138){
if((typeof data72 == "number") && (isFinite(data72))){
if(data72 < 0 || isNaN(data72)){
const err109 = {instancePath:instancePath+"/judgeInfo/passedCount",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/passedCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err109];
}
else {
vErrors.push(err109);
}
errors++;
}
}
}
var valid20 = _errs138 === errors;
}
else {
var valid20 = true;
}
if(valid20){
if(data69.totalCount !== undefined){
let data73 = data69.totalCount;
const _errs140 = errors;
if(!(((typeof data73 == "number") && (!(data73 % 1) && !isNaN(data73))) && (isFinite(data73)))){
const err110 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/totalCount/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err110];
}
else {
vErrors.push(err110);
}
errors++;
}
if(errors === _errs140){
if((typeof data73 == "number") && (isFinite(data73))){
if(data73 < 0 || isNaN(data73)){
const err111 = {instancePath:instancePath+"/judgeInfo/totalCount",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/totalCount/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err111];
}
else {
vErrors.push(err111);
}
errors++;
}
}
}
var valid20 = _errs140 === errors;
}
else {
var valid20 = true;
}
if(valid20){
if(data69.time !== undefined){
let data74 = data69.time;
const _errs142 = errors;
if((!(((typeof data74 == "number") && (!(data74 % 1) && !isNaN(data74))) && (isFinite(data74)))) && (data74 !== null)){
const err112 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/time/type",keyword:"type",params:{type: schema31.oneOf[10].properties.judgeInfo.properties.time.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err112];
}
else {
vErrors.push(err112);
}
errors++;
}
if(errors === _errs142){
if((typeof data74 == "number") && (isFinite(data74))){
if(data74 < 0 || isNaN(data74)){
const err113 = {instancePath:instancePath+"/judgeInfo/time",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/time/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err113];
}
else {
vErrors.push(err113);
}
errors++;
}
}
}
var valid20 = _errs142 === errors;
}
else {
var valid20 = true;
}
if(valid20){
if(data69.memory !== undefined){
let data75 = data69.memory;
const _errs144 = errors;
if((!(((typeof data75 == "number") && (!(data75 % 1) && !isNaN(data75))) && (isFinite(data75)))) && (data75 !== null)){
const err114 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/memory/type",keyword:"type",params:{type: schema31.oneOf[10].properties.judgeInfo.properties.memory.type},message:"must be integer,null"};
if(vErrors === null){
vErrors = [err114];
}
else {
vErrors.push(err114);
}
errors++;
}
if(errors === _errs144){
if((typeof data75 == "number") && (isFinite(data75))){
if(data75 < 0 || isNaN(data75)){
const err115 = {instancePath:instancePath+"/judgeInfo/memory",schemaPath:"#/oneOf/10/properties/judgeInfo/properties/memory/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err115];
}
else {
vErrors.push(err115);
}
errors++;
}
}
}
var valid20 = _errs144 === errors;
}
else {
var valid20 = true;
}
}
}
}
}
}
}
}
else {
const err116 = {instancePath:instancePath+"/judgeInfo",schemaPath:"#/oneOf/10/properties/judgeInfo/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err116];
}
else {
vErrors.push(err116);
}
errors++;
}
}
var valid19 = _errs133 === errors;
}
else {
var valid19 = true;
}
}
}
var _valid0 = _errs131 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 10];
}
else {
if(_valid0){
valid0 = true;
passing0 = 10;
if(props0 !== true){
props0 = props0 || {};
props0.status = true;
props0.judgeInfo = true;
}
}
}
}
}
}
}
}
}
}
}
}
if(!valid0){
const err117 = {instancePath,schemaPath:"#/oneOf",keyword:"oneOf",params:{passingSchemas: passing0},message:"must match exactly one schema in oneOf"};
if(vErrors === null){
vErrors = [err117];
}
else {
vErrors.push(err117);
}
errors++;
validate20.errors = vErrors;
return false;
}
else {
errors = _errs2;
if(vErrors !== null){
if(_errs2){
vErrors.length = _errs2;
}
else {
vErrors = null;
}
}
}
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing9;
if(((data.status === undefined) && (missing9 = "status")) || ((data.judgeInfo === undefined) && (missing9 = "judgeInfo"))){
validate20.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing9},message:"must have required property '"+missing9+"'"}];
return false;
}
}
else {
validate20.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate20.errors = vErrors;
evaluated0.props = props0;
return errors === 0;
}
validate20.evaluated = {"dynamicProps":true,"dynamicItems":false};
