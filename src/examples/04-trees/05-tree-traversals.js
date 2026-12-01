// Tree traversals — rectraced recursive functions draw a recursion tree.
// `manualAdd` is `novis` so stepping skips straight to post-call state.

class TreeNode {
  constructor(value) {
    this.value = value;
    this.left = null;
    this.right = null;
  }
}

class TraversalTree {
  constructor() {
    this.root = null;
  }
}

rectrace function pre(node, preorder) {
  if (node === null) {
    return;
  }
  let rec value = node.value;
  preorder.push(value);
  pre(node.left, preorder);
  pre(node.right, preorder);
}

rectrace function walkIn(node, inorder) {
  if (node === null) {
    return;
  }
  walkIn(node.left, inorder);
  let rec value = node.value;
  inorder.push(value);
  walkIn(node.right, inorder);
}

rectrace function post(node, postorder) {
  if (node === null) {
    return;
  }
  post(node.left, postorder);
  post(node.right, postorder);
  let rec value = node.value;
  postorder.push(value);
}

novis function manualAdd(tree, value) {
  if (tree.root === null) {
    tree.root = new TreeNode(value);
    return true;
  }
  let node = tree.root;
  while (node !== null) {
    if (value < node.value) {
      if (node.left === null) {
        node.left = new TreeNode(value);
        return true;
      }
      node = node.left;
    } else {
      if (node.right === null) {
        node.right = new TreeNode(value);
        return true;
      }
      node = node.right;
    }
  }
  return false;
}

let vis tree = new TraversalTree();
let source = [50, 30, 70, 20, 40, 60, 80];
for (let index = 0; index < source.length; index++) {
  manualAdd(tree, source[index]);
}
let preorder = [];
let inorder = [];
let postorder = [];
pre(tree.root, preorder);
walkIn(tree.root, inorder);
post(tree.root, postorder);
console.log("preorder", preorder);
console.log("inorder", inorder);
console.log("postorder", postorder);
